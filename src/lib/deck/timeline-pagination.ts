import {
	emptyTimelineRuntime,
	getReferencedEventId,
	maxVisibleTimelineEvents,
	mergeTimelineEventIds,
	type TimelineRuntime
} from './timeline-runtime';
import type * as Nostr from 'nostr-typedef';

import type { loadTimelinePage } from './timeline-cache';

type TimelinePaginationOptions = {
	getRuntime: (columnId: string) => TimelineRuntime | undefined;
	setRuntime: (columnId: string, runtime: TimelineRuntime) => void;
	updateRuntime: (columnId: string, patch: Partial<TimelineRuntime>) => void;
	loadEventsByIds: (eventIds: string[]) => Promise<Record<string, Nostr.Event>>;
	loadPage: typeof loadTimelinePage;
};

export function createTimelinePagination({
	getRuntime,
	setRuntime,
	updateRuntime,
	loadEventsByIds,
	loadPage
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
		const runtime = getRuntime(columnId);
		const older = side === 'older';
		if (
			!runtime ||
			runtime.isLoadingOlder ||
			runtime.isLoadingNewer ||
			!(older ? runtime.hasOlderStored : runtime.hasNewerStored)
		) {
			return;
		}

		const loading = older ? 'isLoadingOlder' : 'isLoadingNewer';
		updateRuntime(columnId, { [loading]: true });
		let hydration: Promise<void> | undefined;
		try {
			const page = await loadPage(
				columnId,
				runtime.timelineKey,
				side,
				older ? runtime.cacheWindow?.head : runtime.cacheWindow?.tail
			);
			hydration = applyPage(columnId, runtime, page);
		} finally {
			if (getRuntime(columnId)?.timelineKey === runtime.timelineKey) {
				updateRuntime(columnId, { [loading]: false });
			}
		}
		await hydration;
	}

	async function showOlderRelayPage(
		columnId: string,
		anchor: TimelineRuntime,
		signal: AbortSignal
	) {
		if (signal.aborted) {
			return;
		}
		const page = await loadPage(columnId, anchor.timelineKey, 'oldest');
		await applyPage(columnId, anchor, page, signal);
	}

	function applyPage(
		columnId: string,
		anchor: TimelineRuntime,
		page: Awaited<ReturnType<typeof loadTimelinePage>>,
		signal?: AbortSignal
	) {
		const runtime = getRuntime(columnId);
		if (
			signal?.aborted ||
			runtime?.timelineKey !== anchor.timelineKey ||
			page.eventIds.length === 0
		) {
			return;
		}
		const loadedEventsById = { ...runtime.loadedEventsById, ...page.eventsById };
		const eventIds = page.cacheWindow
			? page.eventIds
			: [
					...new Set([
						...page.eventIds,
						...runtime.liveEventIds.filter(
							(id) => !anchor.liveEventIds.includes(id) && loadedEventsById[id]
						)
					])
				];
		const visible = mergeTimelineEventIds(
			{ ...runtime, loadedEventsById, visibleEventIds: [] },
			eventIds
		);
		setRuntime(
			columnId,
			pruneLoadedEvents({
				...runtime,
				loadedEventsById,
				visibleEventIds: visible.slice(0, maxVisibleTimelineEvents),
				cacheWindow: page.cacheWindow,
				hasOlderStored: page.hasOlderStored || visible.length > maxVisibleTimelineEvents,
				hasNewerStored: page.hasNewerStored
			})
		);
		return hydrateReferencedEvents(columnId, signal);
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

export function pruneLoadedEvents(runtime: TimelineRuntime): TimelineRuntime {
	const retainedEventIds = new Set([...runtime.visibleEventIds, ...runtime.liveEventIds]);
	for (const eventId of runtime.visibleEventIds) {
		const event = runtime.loadedEventsById[eventId];
		for (const id of event ? getTimelineReferenceIds(runtime, event) : []) {
			retainedEventIds.add(id);
		}
	}

	return {
		...runtime,
		loadedEventsById: Object.fromEntries(
			Object.entries(runtime.loadedEventsById).filter(([eventId]) => retainedEventIds.has(eventId))
		)
	};
}
