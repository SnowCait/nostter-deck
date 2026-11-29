import { describe, expect, test, vi } from 'vitest';
import { Repost, ShortTextNote } from 'nostr-tools/kinds';
import type * as Nostr from 'nostr-typedef';
import { createTimelinePagination, pruneLoadedEvents } from './timeline-pagination';
import { emptyTimelineRuntime, type TimelineRuntime } from './timeline-runtime';

function event(
	id: string,
	createdAt: number,
	options: Partial<Pick<Nostr.Event, 'kind' | 'tags'>> = {}
): Nostr.Event {
	return {
		id,
		pubkey: 'a'.repeat(64),
		created_at: createdAt,
		kind: options.kind ?? ShortTextNote,
		tags: options.tags ?? [],
		content: id,
		sig: '0'.repeat(128)
	};
}

function createRuntimeStore(initial: TimelineRuntime) {
	let runtime = initial;

	return {
		getRuntime: () => runtime,
		setRuntime: (_columnId: string, nextRuntime: TimelineRuntime) => {
			runtime = nextRuntime;
		},
		updateRuntime: (_columnId: string, patch: Partial<TimelineRuntime>) => {
			runtime = { ...runtime, ...patch };
		},
		read: () => runtime
	};
}

describe('timeline pagination', () => {
	test('hydrates missing referenced events for visible references', async () => {
		const referencedEventId = '8'.repeat(64);
		const repost = event('6'.repeat(64), 200, {
			kind: Repost,
			tags: [['e', referencedEventId]]
		});
		const referenced = event(referencedEventId, 100);
		const store = createRuntimeStore({
			...emptyTimelineRuntime('timeline'),
			visibleEventIds: [repost.id],
			loadedEventsById: {
				[repost.id]: repost
			}
		});
		const loadEventsByIds = vi.fn(async () => ({ [referenced.id]: referenced }));
		const pagination = createTimelinePagination({
			getRuntime: store.getRuntime,
			setRuntime: store.setRuntime,
			updateRuntime: store.updateRuntime,
			loadEventsByIds,
			loadPage: vi.fn()
		});

		await pagination.hydrateReferencedEvents('column');

		expect(loadEventsByIds).toHaveBeenCalledWith([referencedEventId]);
		expect(store.read().loadedEventsById[referenced.id]).toEqual(referenced);
	});

	test('retains live events while pruning other events', () => {
		const retained = event('7'.repeat(64), 200);
		const stale = event('9'.repeat(64), 100);
		const recentLive = event('8'.repeat(64), 150);
		const runtime = {
			...emptyTimelineRuntime('timeline'),
			visibleEventIds: [retained.id],
			liveEventIds: [recentLive.id],
			unavailableReferenceEventIds: [retained.id, stale.id],
			loadedEventsById: {
				[retained.id]: retained,
				[stale.id]: stale,
				[recentLive.id]: recentLive
			}
		};

		expect(pruneLoadedEvents(runtime)).toMatchObject({
			liveEventIds: [recentLive.id],
			unavailableReferenceEventIds: [retained.id, stale.id],
			loadedEventsById: { [retained.id]: retained, [recentLive.id]: recentLive }
		});
	});
});
