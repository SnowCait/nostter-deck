import { liveQuery } from 'dexie';
import { loadEventsByIds } from '$lib/nostr/event-cache';
import type * as Nostr from 'nostr-typedef';
import {
	loadTimelineEntries,
	loadTimelineEntriesBefore,
	readTimelineCache,
	type TimelineCursor
} from './timeline-cache';
import {
	getReferencedEventId,
	maxVisibleTimelineEvents,
	timelinePageSize,
	type TimelineRuntime
} from './timeline-runtime';

type TimelinePaginationOptions = {
	getRuntime: (columnId: string) => TimelineRuntime | undefined;
	updateRuntime: (columnId: string, patch: Partial<TimelineRuntime>) => void;
};

const pageReadLimit = maxVisibleTimelineEvents + timelinePageSize;

export function createTimelinePagination({ getRuntime, updateRuntime }: TimelinePaginationOptions) {
	const observers = new Map<string, { unsubscribe: () => void; head?: TimelineCursor }>();

	function observe(columnId: string, timelineKey: string, head?: TimelineCursor) {
		observers.get(columnId)?.unsubscribe();
		const subscription = head
			? liveQuery(() =>
					readTimelineCache(async () => {
						const [entries, before] = await Promise.all([
							loadTimelineEntries(columnId, timelineKey, pageReadLimit, head),
							loadTimelineEntriesBefore(columnId, timelineKey, timelinePageSize, head)
						]);
						const visibleEventIds = entries
							.slice(0, maxVisibleTimelineEvents)
							.map(({ eventId }) => eventId);
						const events = await loadEventsByIds(visibleEventIds);
						const getAdditionalReferenceTags = getRuntime(columnId)?.getAdditionalReferenceTags;
						const referenceIds = Object.values(events).flatMap((event) =>
							getTimelineReferenceIds(event, getAdditionalReferenceTags)
						);
						return {
							visibleEventIds,
							loadedEventsById: {
								...events,
								...(await loadEventsByIds([...new Set(referenceIds)]))
							},
							olderPage: getOlderPage(entries),
							newerPage: before[0]
						};
					})
				).subscribe((page) => {
					updateRuntime(columnId, {
						...page,
						livePrefixLength: 0,
						isLoadingOlder: false,
						isLoadingNewer: false
					});
					if (!page.newerPage) {
						observe(columnId, timelineKey);
						void hydrateReferencedEvents(columnId);
					}
				})
			: liveQuery(() =>
					loadTimelineEntries(columnId, timelineKey, maxVisibleTimelineEvents + 1)
				).subscribe((entries) => {
					const shown = new Set(getRuntime(columnId)?.visibleEventIds);
					updateRuntime(columnId, {
						olderPage: entries.some(({ eventId }) => !shown.has(eventId)) ? 'latest' : undefined
					});
				});
		observers.set(columnId, { head, unsubscribe: () => subscription.unsubscribe() });
	}

	function start(columnId: string, timelineKey: string) {
		observe(columnId, timelineKey);
		return () => {
			observers.get(columnId)?.unsubscribe();
			observers.delete(columnId);
		};
	}

	async function loadOlder(columnId: string, ifCacheExhausted?: () => void) {
		const runtime = getRuntime(columnId);
		const observer = observers.get(columnId);
		if (!runtime || !observer || runtime.isLoadingOlder || runtime.isLoadingNewer) {
			return;
		}
		if (!runtime.olderPage && !ifCacheExhausted) {
			return;
		}

		updateRuntime(columnId, { isLoadingOlder: true });
		if (runtime.olderPage && runtime.olderPage !== 'latest') {
			observe(columnId, runtime.timelineKey, runtime.olderPage);
			return;
		}

		// Choose an indexed range from a fresh read before falling back to a relay.
		let head: TimelineCursor | undefined;
		try {
			const entries = await loadTimelineEntries(
				columnId,
				runtime.timelineKey,
				pageReadLimit,
				observer.head
			);
			head = getOlderPage(entries, observer.head ? undefined : new Set(runtime.visibleEventIds));
		} finally {
			if (!head && observers.get(columnId) === observer) {
				updateRuntime(columnId, { isLoadingOlder: false });
			}
		}
		if (observers.get(columnId) !== observer) {
			return;
		}
		if (head) {
			observe(columnId, runtime.timelineKey, head);
		} else {
			ifCacheExhausted?.();
		}
	}

	function loadNewer(columnId: string) {
		const runtime = getRuntime(columnId);
		if (!runtime?.newerPage || runtime.isLoadingOlder || runtime.isLoadingNewer) {
			return;
		}
		updateRuntime(columnId, { isLoadingNewer: true });
		observe(columnId, runtime.timelineKey, runtime.newerPage);
	}

	async function showOlderRelayPage(columnId: string, timelineKey: string, signal: AbortSignal) {
		const entries = await loadTimelineEntriesBefore(
			columnId,
			timelineKey,
			maxVisibleTimelineEvents
		);
		if (signal.aborted || entries.length === 0) {
			return;
		}
		updateRuntime(columnId, { isLoadingOlder: true });
		observe(columnId, timelineKey, entries[0]);
	}

	async function hydrateReferencedEvents(columnId: string) {
		const runtime = getRuntime(columnId);
		if (!runtime) {
			return;
		}
		const missing = new Set(
			[
				...runtime.visibleEventIds.map((id) => runtime.loadedEventsById[id]),
				...(runtime.initialPreview ?? [])
			].flatMap((event) =>
				getTimelineReferenceIds(event, runtime.getAdditionalReferenceTags).filter(
					(id) => !runtime.loadedEventsById[id]
				)
			)
		);
		if (missing.size === 0) {
			return;
		}
		const references = await loadEventsByIds([...missing]);
		const current = getRuntime(columnId);
		if (current?.timelineKey === runtime.timelineKey) {
			updateRuntime(columnId, {
				loadedEventsById: retainVisibleEvents(current, {
					...current.loadedEventsById,
					...references
				})
			});
		}
	}

	return {
		start,
		loadOlder,
		loadNewer,
		showOlderRelayPage,
		hydrateReferencedEvents,
		isViewingCache(columnId: string) {
			const observer = observers.get(columnId);
			return observer && observer.head !== undefined;
		}
	};
}

function getOlderPage(entries: TimelineCursor[], shown?: Set<string>) {
	const offset = Math.max(0, Math.min(timelinePageSize, entries.length - maxVisibleTimelineEvents));
	// Keep any posts skipped by the live order in the first indexed window.
	const firstUnseen = shown ? entries.findIndex(({ eventId }) => !shown.has(eventId)) : -1;
	if (firstUnseen !== -1) {
		return entries[Math.min(firstUnseen, offset)];
	}
	return offset > 0 ? entries[offset] : undefined;
}

function getTimelineReferenceIds(
	event: Nostr.Event,
	getAdditionalReferenceTags?: TimelineRuntime['getAdditionalReferenceTags']
) {
	const id = getReferencedEventId(event);
	return [...(id ? [id] : []), ...(getAdditionalReferenceTags?.(event).map((tag) => tag[1]) ?? [])];
}

export function retainVisibleEvents(
	runtime: Pick<
		TimelineRuntime,
		'visibleEventIds' | 'getAdditionalReferenceTags' | 'initialPreview'
	>,
	eventsById: Record<string, Nostr.Event>
) {
	const retainedIds = new Set(runtime.visibleEventIds);
	for (const event of [
		...runtime.visibleEventIds.map((id) => eventsById[id]),
		...(runtime.initialPreview ?? [])
	]) {
		for (const referenceId of getTimelineReferenceIds(event, runtime.getAdditionalReferenceTags)) {
			retainedIds.add(referenceId);
		}
	}
	return Object.fromEntries(Object.entries(eventsById).filter(([id]) => retainedIds.has(id)));
}
