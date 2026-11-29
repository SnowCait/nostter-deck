import {
	emptyTimelineRuntime,
	getReferencedEventId,
	maxVisibleTimelineEvents,
	mergeTimelineEventIds,
	timelinePageSize,
	type TimelineRuntime
} from './timeline-runtime';
import type * as Nostr from 'nostr-typedef';

export type TimelineCursor = {
	createdAt: number;
	eventId: string;
};

type TimelineCachePage = {
	eventsById: Record<string, Nostr.Event>;
};

type TimelinePaginationOptions = {
	getRuntime: (columnId: string) => TimelineRuntime | undefined;
	setRuntime: (columnId: string, runtime: TimelineRuntime) => void;
	updateRuntime: (columnId: string, patch: Partial<TimelineRuntime>) => void;
	loadEventsByIds: (eventIds: string[]) => Promise<Record<string, Nostr.Event>>;
	loadOlderTimelineEvents: (
		columnId: string,
		timelineKey: string,
		cursor: TimelineCursor,
		limit: number
	) => Promise<TimelineCachePage>;
	loadNewerTimelineEvents: (
		columnId: string,
		timelineKey: string,
		cursor: TimelineCursor,
		limit: number
	) => Promise<TimelineCachePage>;
	hasOlderTimelineEvents: (
		columnId: string,
		timelineKey: string,
		cursor: TimelineCursor
	) => Promise<boolean>;
	hasNewerTimelineEvents: (
		columnId: string,
		timelineKey: string,
		cursor: TimelineCursor
	) => Promise<boolean>;
};

export function createTimelinePagination({
	getRuntime,
	setRuntime,
	updateRuntime,
	loadEventsByIds,
	loadOlderTimelineEvents,
	loadNewerTimelineEvents,
	hasOlderTimelineEvents,
	hasNewerTimelineEvents
}: TimelinePaginationOptions) {
	async function hydrateReferencedEvents(columnId: string, signal?: AbortSignal) {
		const runtime = getRuntime(columnId) ?? emptyTimelineRuntime();
		const referencedEventIds = getMissingReferencedEventIds(runtime);
		if (referencedEventIds.length === 0) {
			return;
		}

		const referencedEventsById = await loadEventsByIds(referencedEventIds);
		const currentRuntime = getRuntime(columnId);
		if (signal?.aborted || currentRuntime?.timelineKey !== runtime.timelineKey) {
			return;
		}
		setRuntime(
			columnId,
			pruneLoadedEvents({
				...currentRuntime,
				loadedEventsById: {
					...currentRuntime.loadedEventsById,
					...referencedEventsById
				}
			})
		);
	}

	async function loadCachedPage(columnId: string, side: 'older' | 'newer') {
		const runtime = getRuntime(columnId) ?? emptyTimelineRuntime();
		const older = side === 'older';
		if (
			older
				? runtime.isLoadingOlder || !runtime.hasOlderStored
				: runtime.isLoadingNewer || !runtime.hasNewerStored
		) {
			return;
		}

		const cursor = getVisibleCursor(runtime, side);
		if (!cursor) {
			return;
		}

		updateRuntime(columnId, older ? { isLoadingOlder: true } : { isLoadingNewer: true });
		const loadPage = older ? loadOlderTimelineEvents : loadNewerTimelineEvents;
		const page = await loadPage(columnId, runtime.timelineKey, cursor, timelinePageSize);
		await applyPage(columnId, runtime, page.eventsById, side);
	}

	async function showOlderRelayPage(
		columnId: string,
		anchor: TimelineRuntime,
		events: Nostr.Event[],
		signal: AbortSignal
	) {
		await applyPage(
			columnId,
			anchor,
			Object.fromEntries(events.map((event) => [event.id, event])),
			'older',
			signal
		);
	}

	async function applyPage(
		columnId: string,
		anchor: TimelineRuntime,
		eventsById: Record<string, Nostr.Event>,
		side: 'older' | 'newer',
		signal?: AbortSignal
	) {
		const { timelineKey } = anchor;
		while (true) {
			const runtime = getRuntime(columnId);
			if (signal?.aborted || runtime?.timelineKey !== timelineKey) {
				return;
			}
			const runtimeWithPage = {
				...runtime,
				loadedEventsById: { ...anchor.loadedEventsById, ...runtime.loadedEventsById, ...eventsById }
			};
			const merged = mergeTimelineEventIds(runtimeWithPage, [
				...runtime.visibleEventIds,
				...anchor.visibleEventIds,
				...Object.keys(eventsById)
			]);
			const next = {
				...runtimeWithPage,
				visibleEventIds: trimVisibleEventIds(merged, side === 'older' ? 'newer' : 'older')
			};
			const tail = getVisibleCursor(next, 'older');
			const head = getVisibleCursor(next, 'newer');
			const [hasOlderStored, hasNewerStored] = await Promise.all([
				tail ? hasOlderTimelineEvents(columnId, timelineKey, tail) : false,
				head ? hasNewerTimelineEvents(columnId, timelineKey, head) : false
			]);
			if (signal?.aborted) {
				return;
			}
			if (getRuntime(columnId) !== runtime) {
				continue;
			}
			setRuntime(
				columnId,
				pruneLoadedEvents({
					...next,
					hasOlderStored,
					hasNewerStored,
					...(side === 'older' ? { isLoadingOlder: false } : { isLoadingNewer: false })
				})
			);
			break;
		}
		await hydrateReferencedEvents(columnId, signal);
	}

	return {
		hydrateReferencedEvents,
		loadOlder: (columnId: string) => loadCachedPage(columnId, 'older'),
		showOlderRelayPage,
		loadNewer: (columnId: string) => loadCachedPage(columnId, 'newer')
	};
}

function getTimelineReferenceIds(runtime: TimelineRuntime, event: Nostr.Event) {
	const id = getReferencedEventId(event);
	return [
		...(id ? [id] : []),
		...(runtime.getAdditionalReferenceTags?.(event).map((tag) => tag[1]) ?? [])
	];
}

export function getMissingReferencedEventIds(runtime: TimelineRuntime) {
	return runtime.visibleEventIds
		.map((eventId) => runtime.loadedEventsById[eventId])
		.flatMap((event) => (event ? getTimelineReferenceIds(runtime, event) : []))
		.filter((eventId) => !runtime.loadedEventsById[eventId]);
}

export function trimVisibleEventIds(eventIds: string[], trimSide: 'newer' | 'older') {
	if (eventIds.length <= maxVisibleTimelineEvents) {
		return eventIds;
	}

	return trimSide === 'newer'
		? eventIds.slice(eventIds.length - maxVisibleTimelineEvents)
		: eventIds.slice(0, maxVisibleTimelineEvents);
}

export function getVisibleCursor(runtime: TimelineRuntime, side: 'newer' | 'older') {
	const eventId = side === 'newer' ? runtime.visibleEventIds[0] : runtime.visibleEventIds.at(-1);
	return getEventCursor(runtime.loadedEventsById[eventId ?? '']);
}

export function getEventCursor(event?: Nostr.Event): TimelineCursor | null {
	return event ? { createdAt: event.created_at, eventId: event.id } : null;
}

export function pruneLoadedEvents(runtime: TimelineRuntime): TimelineRuntime {
	const retainedEventIds = new Set(runtime.visibleEventIds);
	for (const eventId of runtime.visibleEventIds) {
		const event = runtime.loadedEventsById[eventId];
		for (const id of event ? getTimelineReferenceIds(runtime, event) : []) {
			retainedEventIds.add(id);
		}
	}

	return {
		...runtime,
		liveEventIds: runtime.liveEventIds.filter((eventId) => retainedEventIds.has(eventId)),
		loadedEventsById: Object.fromEntries(
			Object.entries(runtime.loadedEventsById).filter(([eventId]) => retainedEventIds.has(eventId))
		)
	};
}
