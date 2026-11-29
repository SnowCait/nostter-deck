import {
	emptyTimelineRuntime,
	maxVisibleTimelineEvents,
	mergeLiveEventIds,
	mergeTimelineEventBatch,
	type TimelineRuntime
} from './timeline-runtime';
import { pruneLoadedEvents } from './timeline-pagination';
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
		if (!runtime.visibleEventIds.includes(referenceEventId)) {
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

		pendingBatches.delete(columnId);
		const events = deduplicatePendingEvents(pendingBatch.events);
		void storeTimelineEvents(
			columnId,
			pendingBatch.timelineKey,
			events.map(({ event }) => event)
		);

		const runtime = getRuntime(columnId) ?? emptyTimelineRuntime();
		if (runtime.timelineKey !== pendingBatch.timelineKey) {
			return;
		}

		const initialIds = events.flatMap(({ event, phase }) =>
			phase === 'initial' ? [event.id] : []
		);
		const liveIds = events.flatMap(({ event, phase }) => (phase === 'live' ? [event.id] : []));
		const runtimeWithEvents = {
			...runtime,
			loadedEventsById: {
				...runtime.loadedEventsById,
				...Object.fromEntries(events.map(({ event }) => [event.id, event]))
			}
		};
		const liveEventIds = mergeLiveEventIds(runtime.liveEventIds, liveIds).slice(
			0,
			maxVisibleTimelineEvents
		);
		if (runtime.cacheWindow || runtime.isLoadingOlder || runtime.isLoadingNewer) {
			setRuntime(columnId, pruneLoadedEvents({ ...runtimeWithEvents, liveEventIds }));
			return;
		}
		const nextVisibleEventIds = mergeTimelineEventBatch(runtimeWithEvents, initialIds, liveIds);

		const trimmedVisibleEventIds = nextVisibleEventIds.slice(0, maxVisibleTimelineEvents);
		const referencedEvents = [...pendingBatch.referencedEvents.values()].flatMap(
			({ sourceId, event }) =>
				trimmedVisibleEventIds.includes(sourceId) ? [[event.id, event] as const] : []
		);

		setRuntime(
			columnId,
			pruneLoadedEvents({
				...runtimeWithEvents,
				liveEventIds,
				visibleEventIds: trimmedVisibleEventIds,
				loadedEventsById: {
					...runtimeWithEvents.loadedEventsById,
					...Object.fromEntries(referencedEvents)
				},
				hasOlderStored:
					runtimeWithEvents.hasOlderStored ||
					nextVisibleEventIds.length > trimmedVisibleEventIds.length
			})
		);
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
