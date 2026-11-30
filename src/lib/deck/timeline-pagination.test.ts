import { describe, expect, test, vi } from 'vitest';
import { Repost, ShortTextNote } from 'nostr-tools/kinds';
import type * as Nostr from 'nostr-typedef';
import { createTimelinePagination } from './timeline-pagination';
import { loadEventsByIds } from '$lib/nostr/event-cache';
import { emptyTimelineRuntime, type TimelineRuntime } from './timeline-runtime';

vi.mock('$lib/nostr/event-cache', () => ({ loadEventsByIds: vi.fn() }));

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
		vi.mocked(loadEventsByIds).mockResolvedValueOnce({ [referenced.id]: referenced });
		const pagination = createTimelinePagination(store);

		await pagination.hydrateReferencedEvents('column');

		expect(loadEventsByIds).toHaveBeenCalledWith([referencedEventId]);
		expect(store.read().loadedEventsById[referenced.id]).toEqual(referenced);
	});
});
