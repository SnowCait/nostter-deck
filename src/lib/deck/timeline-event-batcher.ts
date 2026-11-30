import {
	emptyTimelineRuntime,
	orderTimelineEventIds,
	type TimelineRuntime
} from './timeline-runtime';
import { retainVisibleEvents } from './timeline-pagination';
import type { TimelineEventPhase } from '$lib/nostr/timeline';
import type * as Nostr from 'nostr-typedef';

type PendingTimelineEvent = {
	event: Nostr.Event;
	phase: TimelineEventPhase;
};

type PendingTimelineBatch = {
	timelineKey: string;
	events: PendingTimelineEvent[];
	referencedEvents: Map<string, { sourceId: string; event: Nostr.Event }>;
	timeoutId: ReturnType<typeof setTimeout>;
};

type TimelineEventBatcherOptions = {
	getRuntime: (columnId: string) => TimelineRuntime | undefined;
	setRuntime: (columnId: string, runtime: TimelineRuntime) => void;
	updateRuntime: (columnId: string, patch: Partial<TimelineRuntime>) => void;
	storeEvent: (event: Nostr.Event) => Promise<void>;
	storeTimelineEvents: (
		columnId: string,
		timelineKey: string,
		events: Nostr.Event[]
	) => Promise<void>;
	hydrateReferencedEvents: (columnId: string) => Promise<void>;
	isViewingCache: (columnId: string) => boolean | undefined;
	batchDelayMs?: number;
};

export const timelineEventBatchDelayMs = 16;

export function createTimelineEventBatcher({
	getRuntime,
	setRuntime,
	updateRuntime,
	storeEvent,
	storeTimelineEvents,
	hydrateReferencedEvents,
	isViewingCache,
	batchDelayMs = timelineEventBatchDelayMs
}: TimelineEventBatcherOptions) {
	const pendingBatches = new Map<string, PendingTimelineBatch>();

	function addEvent(
		columnId: string,
		timelineKey: string,
		event: Nostr.Event,
		phase: TimelineEventPhase
	) {
		const runtime = getRuntime(columnId) ?? emptyTimelineRuntime();
		if (runtime.timelineKey !== timelineKey) {
			return;
		}

		const pendingBatch = pendingBatches.get(columnId);
		if (pendingBatch?.timelineKey === timelineKey) {
			pendingBatch.events.push({ event, phase });
			return;
		}

		cancelPendingBatch(columnId);
		const referencedEvents: PendingTimelineBatch['referencedEvents'] = new Map();
		const nextBatch: PendingTimelineBatch = {
			timelineKey,
			events: [{ event, phase }],
			referencedEvents,
			timeoutId: setTimeout(() => flushPendingBatch(columnId), batchDelayMs)
		};
		pendingBatches.set(columnId, nextBatch);
	}

	function setInitialPreview(columnId: string, events: Nostr.Event[], committed?: boolean) {
		if (committed) {
			flushPendingBatch(columnId);
		}
		const runtime = getRuntime(columnId);
		if (!runtime) {
			return;
		}
		const next = { ...runtime, initialPreview: events };
		setRuntime(columnId, {
			...next,
			loadedEventsById: retainVisibleEvents(next, runtime.loadedEventsById)
		});
		if (events.length > 0) {
			void hydrateReferencedEvents(columnId);
		}
	}

	function addReferencedEvent(columnId: string, referenceEventId: string, event: Nostr.Event) {
		void storeEvent(event);
		const pendingBatch = pendingBatches.get(columnId);
		if (pendingBatch?.events.some(({ event }) => event.id === referenceEventId)) {
			pendingBatch.referencedEvents.set(`${referenceEventId}:${event.id}`, {
				sourceId: referenceEventId,
				event
			});
			return;
		}

		const runtime = getRuntime(columnId) ?? emptyTimelineRuntime();
		if (
			!runtime.visibleEventIds.includes(referenceEventId) &&
			!runtime.initialPreview?.some(({ id }) => id === referenceEventId)
		) {
			return;
		}

		setRuntime(columnId, {
			...runtime,
			loadedEventsById: {
				...runtime.loadedEventsById,
				[event.id]: event
			},
			unavailableReferenceEventIds: runtime.unavailableReferenceEventIds.filter(
				(eventId) => eventId !== referenceEventId
			)
		});
	}

	function markReferencedEventUnavailable(columnId: string, referenceEventId: string) {
		const runtime = getRuntime(columnId) ?? emptyTimelineRuntime();
		updateRuntime(columnId, {
			unavailableReferenceEventIds: runtime.unavailableReferenceEventIds.includes(referenceEventId)
				? runtime.unavailableReferenceEventIds
				: [...runtime.unavailableReferenceEventIds, referenceEventId]
		});
	}

	function flushPendingBatch(columnId: string) {
		const pendingBatch = pendingBatches.get(columnId);
		if (!pendingBatch) {
			return;
		}

		clearTimeout(pendingBatch.timeoutId);
		pendingBatches.delete(columnId);
		const events = deduplicatePendingEvents(pendingBatch.events);
		const stored = storeTimelineEvents(
			columnId,
			pendingBatch.timelineKey,
			events.map(({ event }) => event)
		);

		if (isViewingCache(columnId)) {
			// The cached page may have read its snapshot before this batch was stored.
			void stored.then(() => {
				if (isViewingCache(columnId) === false) {
					applyBatch(columnId, pendingBatch, events, false);
				}
			});
			return;
		}

		applyBatch(columnId, pendingBatch, events, true);
	}

	function applyBatch(
		columnId: string,
		pendingBatch: PendingTimelineBatch,
		events: PendingTimelineEvent[],
		inArrivalOrder: boolean
	) {
		const runtime = getRuntime(columnId) ?? emptyTimelineRuntime();
		if (runtime.timelineKey !== pendingBatch.timelineKey) {
			return;
		}

		const eventsById = {
			...runtime.loadedEventsById,
			...Object.fromEntries(events.map(({ event }) => [event.id, event]))
		};
		const { visibleEventIds, livePrefixLength } = orderTimelineEventIds(
			[
				...(inArrivalOrder
					? events.toReversed().flatMap(({ event, phase }) => (phase === 'live' ? [event.id] : []))
					: []),
				...runtime.visibleEventIds.slice(0, runtime.livePrefixLength)
			],
			[
				...runtime.visibleEventIds.slice(runtime.livePrefixLength),
				...events.flatMap(({ event, phase }) =>
					!inArrivalOrder || phase === 'initial' ? [event.id] : []
				)
			],
			eventsById
		);
		for (const { sourceId, event } of pendingBatch.referencedEvents.values()) {
			if (visibleEventIds.includes(sourceId)) {
				eventsById[event.id] = event;
			}
		}

		setRuntime(columnId, {
			...runtime,
			visibleEventIds,
			livePrefixLength,
			loadedEventsById: retainVisibleEvents({ ...runtime, visibleEventIds }, eventsById)
		});
		void hydrateReferencedEvents(columnId);
	}

	function cancelPendingBatch(columnId: string) {
		const pendingBatch = pendingBatches.get(columnId);
		if (!pendingBatch) {
			return;
		}

		clearTimeout(pendingBatch.timeoutId);
		pendingBatches.delete(columnId);
	}

	function stop() {
		for (const columnId of pendingBatches.keys()) {
			cancelPendingBatch(columnId);
		}
	}

	return {
		addEvent,
		setInitialPreview,
		addReferencedEvent,
		markReferencedEventUnavailable,
		cancelPendingBatch,
		flushPendingBatch,
		stop
	};
}

export function deduplicatePendingEvents(events: PendingTimelineEvent[]) {
	const byId = new Map<string, PendingTimelineEvent>();
	for (const entry of events) {
		if (entry.phase === 'initial' && byId.get(entry.event.id)?.phase === 'live') {
			continue;
		}
		byId.delete(entry.event.id);
		byId.set(entry.event.id, entry);
	}
	return [...byId.values()];
}
