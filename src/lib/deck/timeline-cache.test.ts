import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { Repost } from 'nostr-tools/kinds';
import type * as Nostr from 'nostr-typedef';
import {
	onTestFinished,
	afterAll,
	afterEach,
	beforeEach,
	describe,
	expect,
	test,
	vi
} from 'vitest';
import * as cache from './timeline-cache';
import { createTimelineEventBatcher } from './timeline-event-batcher';
import { createTimelinePagination } from './timeline-pagination';
import { emptyTimelineRuntime, type TimelineRuntime } from './timeline-runtime';
import { sessionCacheDb } from '$lib/platform/session-cache-database';
import { loadEventById, loadEventsByIds, storeEvent, storeEvents } from '$lib/nostr/event-cache';
import {
	clearTimelineColumn,
	loadTimelineEntries,
	loadTimelineEntriesBefore,
	resetSessionTimelineCache,
	storeTimelineEvents
} from './timeline-cache';

function event(id: string, created_at = 100): Nostr.Event {
	return {
		id,
		created_at,
		pubkey: 'a'.repeat(64),
		kind: 1,
		tags: [],
		content: id,
		sig: '0'.repeat(128)
	};
}

beforeEach(async () => {
	// fake-indexeddb treats repeated array references as cyclic keys. Dexie.maxKey is
	// reused in compound bounds, so give the test adapter equivalent independent arrays.
	const bound = IDBKeyRange.bound.bind(IDBKeyRange);
	const copyKey = (key: unknown): unknown => (Array.isArray(key) ? key.map(copyKey) : key);
	vi.spyOn(IDBKeyRange, 'bound').mockImplementation((lower, upper, lowerOpen, upperOpen) =>
		bound(copyKey(lower), copyKey(upper), lowerOpen, upperOpen)
	);
	await resetSessionTimelineCache();
});
afterEach(() => vi.restoreAllMocks());
afterAll(() => sessionCacheDb.close());

function openTimeline() {
	let runtime: TimelineRuntime = emptyTimelineRuntime('key');
	const store = {
		getRuntime: () => runtime,
		setRuntime: (_id: string, next: TimelineRuntime) => {
			runtime = next;
		},
		updateRuntime: (_id: string, patch: Partial<TimelineRuntime>) => {
			runtime = { ...runtime, ...patch };
		}
	};
	const pagination = createTimelinePagination(store);
	const batcher = createTimelineEventBatcher({
		...store,
		storeEvent,
		storeTimelineEvents: (...args) => storeTimelineEvents(...args),
		hydrateReferencedEvents: pagination.hydrateReferencedEvents,
		isViewingCache: pagination.isViewingCache
	});
	const stop = pagination.start('column', 'key');
	onTestFinished(() => {
		stop();
		batcher.stop();
	});
	return {
		...pagination,
		getRuntime: store.getRuntime,
		setInitialPreview: (events: Nostr.Event[]) => batcher.setInitialPreview('column', events),
		receive(events: Nostr.Event[], phase: 'live' | 'initial') {
			for (const post of events) {
				batcher.addEvent('column', 'key', post, phase);
			}
			batcher.flushPendingBatch('column');
		}
	};
}

describe('shared session event and Deck timeline cache', () => {
	test('includes unseen posts when switching from live arrival order to indexed pages', async () => {
		const timeline = openTimeline();
		const posts = Array.from({ length: 300 }, (_, index) => event(`post-${index}`, 300 - index));
		const arrivals = [...posts.slice(201), posts[0], ...posts.slice(1, 201)];
		const ids = posts.map(({ id }) => id);
		timeline.receive(arrivals, 'live');
		expect(timeline.getRuntime().visibleEventIds).toEqual(ids.slice(1, 201).reverse());
		await vi.waitFor(() => expect(timeline.getRuntime().olderPage).toBeDefined());
		expect(timeline.getRuntime().visibleEventIds[0]).toBe(posts[200].id);

		await timeline.loadOlder('column');
		await vi.waitFor(() =>
			expect(timeline.getRuntime().visibleEventIds).toEqual(ids.slice(0, 200))
		);
		const original = event('preview-reference');
		const preview = { ...event('preview', 400), kind: Repost, tags: [['e', original.id]] };
		await storeEvent(original);
		timeline.setInitialPreview([preview]);
		await vi.waitFor(() =>
			expect(timeline.getRuntime().loadedEventsById[original.id]).toEqual(original)
		);

		await timeline.loadOlder('column');
		await vi.waitFor(() => expect(timeline.getRuntime().visibleEventIds).toEqual(ids.slice(100)));
		expect(timeline.getRuntime().loadedEventsById[original.id]).toBeUndefined();
		timeline.loadNewer('column');
		await vi.waitFor(() => {
			expect(timeline.getRuntime().visibleEventIds).toEqual(ids.slice(0, 200));
			expect(timeline.getRuntime().loadedEventsById[original.id]).toEqual(original);
		});
		timeline.setInitialPreview([]);
		expect(timeline.getRuntime().loadedEventsById[original.id]).toBeUndefined();

		const future = event('future', 600);
		const backdated = event('backdated', 5);
		timeline.receive([future, backdated], 'live');
		await vi.waitFor(() =>
			expect(timeline.getRuntime().visibleEventIds.slice(0, 2)).toEqual([backdated.id, future.id])
		);
	});

	test('shows events written during the return to the latest page', async () => {
		const timeline = openTimeline();
		const posts = Array.from({ length: 201 }, (_, index) => event(`post-${index}`, 300 - index));
		timeline.receive(posts, 'initial');
		await vi.waitFor(() => expect(timeline.getRuntime().olderPage).toBeDefined());
		await timeline.loadOlder('column');
		await vi.waitFor(() => expect(timeline.getRuntime().newerPage).toBeDefined());

		let pageRead = false;
		const finishRead = Promise.withResolvers<void>();
		onTestFinished(() => finishRead.resolve());
		const read = cache.readTimelineCache;
		vi.spyOn(cache, 'readTimelineCache').mockImplementationOnce(async (query) => {
			const page = await read(query);
			pageRead = true;
			await finishRead.promise;
			return page;
		});

		timeline.loadNewer('column');
		await vi.waitFor(() => expect(pageRead).toBe(true));
		// Hold the real write transaction open until the read snapshot has been displayed.
		const finishWrite = Promise.withResolvers<void>();
		onTestFinished(() => finishWrite.resolve());
		const write = cache.storeTimelineEvents;
		vi.spyOn(cache, 'storeTimelineEvents').mockImplementation((...args) =>
			sessionCacheDb.transaction('rw', ['events', 'timelineEvents'], async () => {
				await Dexie.waitFor(finishWrite.promise);
				await write(...args);
			})
		);

		const live = event('return-live', 320);
		const initial = event('return-initial', 330);
		timeline.receive([live], 'live');
		timeline.receive([initial], 'initial');
		finishRead.resolve();
		await vi.waitFor(() => expect(timeline.isViewingCache('column')).toBe(false));
		expect(timeline.getRuntime().visibleEventIds).toEqual(posts.slice(0, 200).map(({ id }) => id));

		const next = event('next-live', 315);
		const last = event('last-live', 310);
		timeline.receive([next, last], 'live');
		finishWrite.resolve();

		await vi.waitFor(async () => {
			const entries = await loadTimelineEntries('column', 'key', 2);
			expect(entries.map(({ eventId }) => eventId)).toEqual([initial.id, live.id]);
		});
		await vi.waitFor(() => {
			expect(timeline.getRuntime().newerPage).toBeUndefined();
			expect(timeline.getRuntime().olderPage).toBe('latest');
			expect(timeline.getRuntime().visibleEventIds).toEqual([
				last.id,
				next.id,
				initial.id,
				live.id,
				...posts.slice(0, 196).map(({ id }) => id)
			]);
		});
	});

	test('keeps all cached posts reachable when initial and live posts arrive during paging', async () => {
		const timeline = openTimeline();
		const initial = Array.from({ length: 300 }, (_, index) =>
			event(`initial-${index}`, 300 - index)
		);
		timeline.receive(initial.toReversed(), 'initial');
		expect(timeline.getRuntime().visibleEventIds).toEqual(
			initial.slice(0, 200).map(({ id }) => id)
		);
		await vi.waitFor(() => expect(timeline.getRuntime().olderPage).toBeDefined());

		let firstReadFinished = false;
		const emitPage = Promise.withResolvers<void>();
		onTestFinished(() => emitPage.resolve());
		const read = cache.readTimelineCache;
		vi.spyOn(cache, 'readTimelineCache').mockImplementationOnce(async (query) => {
			const page = await read(query);
			firstReadFinished = true;
			await emitPage.promise;
			return page;
		});
		await timeline.loadOlder('column');
		await vi.waitFor(() => expect(firstReadFinished).toBe(true));
		const live = Array.from({ length: 220 }, (_, index) => event(`live-${index}`, 301 + index));
		const original = event('original', 99);
		const lateInitial = {
			...event('late-initial', 100),
			kind: Repost,
			tags: [['e', original.id]]
		};
		timeline.receive(live.toReversed(), 'live');
		await storeEvent(original);
		timeline.receive([lateInitial], 'initial');
		await loadTimelineEntries('column', 'key', 1);
		emitPage.resolve();

		await vi.waitFor(() => expect(timeline.getRuntime().visibleEventIds).toContain(lateInitial.id));
		expect(timeline.getRuntime().visibleEventIds[0]).toBe(initial[100].id);
		expect(timeline.getRuntime().loadedEventsById[original.id]).toEqual(original);
		await timeline.loadOlder('column');
		await vi.waitFor(() =>
			expect(timeline.getRuntime().visibleEventIds).toContain(initial[299].id)
		);
		expect(timeline.getRuntime().olderPage).toBeUndefined();

		const older = event('previously-missing', 0);
		const oldestPage = timeline.getRuntime().visibleEventIds;
		await storeTimelineEvents('column', 'key', [older]);
		await vi.waitFor(() => expect(timeline.getRuntime().olderPage).toBeDefined());
		expect(timeline.getRuntime().visibleEventIds).toEqual(oldestPage);
		await timeline.loadOlder('column');
		await vi.waitFor(() => expect(timeline.getRuntime().visibleEventIds.at(-1)).toBe(older.id));

		const visited = new Set(timeline.getRuntime().visibleEventIds);
		for (let page = 0; page < 5 && timeline.getRuntime().newerPage; page++) {
			timeline.loadNewer('column');
			await vi.waitFor(() => expect(timeline.getRuntime().isLoadingNewer).toBe(false));
			expect(timeline.getRuntime().visibleEventIds).toHaveLength(200);
			timeline.getRuntime().visibleEventIds.forEach((id) => visited.add(id));
		}
		expect(timeline.getRuntime().newerPage).toBeUndefined();
		expect(visited).toEqual(new Set([...initial, ...live, lateInitial, older].map(({ id }) => id)));
	});

	test('opens existing version 1 data without changing its schema or records', async () => {
		sessionCacheDb.close();
		const legacy = new Dexie('nostter-deck-session');
		legacy.version(1).stores({
			events: '&eventId, kind, pubkey, createdAt, [kind+pubkey]',
			timelineEvents:
				'&timelineEventKey, columnId, [columnId+timelineKey+sortCreatedAt+eventId], [columnId+timelineKey+eventId]'
		});
		const source = event('legacy');
		const record = {
			eventId: source.id,
			kind: 1,
			pubkey: source.pubkey,
			createdAt: 100,
			storedAt: 123,
			event: source
		};
		await legacy.table('events').put(record);
		await legacy.table('timelineEvents').put({
			timelineEventKey: 'column:key:legacy',
			columnId: 'column',
			timelineKey: 'key',
			eventId: source.id,
			createdAt: 100,
			sortCreatedAt: -100
		});
		legacy.close();

		await sessionCacheDb.open();
		expect(sessionCacheDb.verno).toBe(1);
		expect(await sessionCacheDb.table('events').get(source.id)).toEqual(record);
		expect(await loadEventById(source.id)).toEqual(source);
		expect((await loadTimelineEntries('column', 'key', 10)).map(({ eventId }) => eventId)).toEqual([
			source.id
		]);
		expect(sessionCacheDb.table('events').schema.indexes.map((index) => index.src)).toEqual([
			'kind',
			'pubkey',
			'createdAt',
			'[kind+pubkey]'
		]);
		expect(sessionCacheDb.table('timelineEvents').schema.indexes.map((index) => index.src)).toEqual(
			['columnId', '[columnId+timelineKey+sortCreatedAt+eventId]', '[columnId+timelineKey+eventId]']
		);
	});

	test('stores and retrieves shared events without creating column indexes', async () => {
		const first = event('first');
		const second = event('second');
		await storeEvent(first);
		await storeEvents([second]);
		expect(await loadEventById('first')).toEqual(first);
		expect(await loadEventById('missing')).toBeUndefined();
		expect(await loadEventsByIds(['second', 'missing', 'first'])).toEqual({ first, second });
		expect(await sessionCacheDb.table('timelineEvents').count()).toBe(0);
	});

	test('preserves indexed paging order and cursor boundaries including timestamp ties', async () => {
		const events = [event('a', 300), event('b', 200), event('c', 200), event('d', 100)];
		await storeTimelineEvents('column', 'key', [...events].reverse());
		expect((await loadTimelineEntries('column', 'key', 2)).map(({ eventId }) => eventId)).toEqual([
			'a',
			'b'
		]);
		const cursor = { createdAt: 200, eventId: 'c' };
		expect(
			(await loadTimelineEntries('column', 'key', 3, cursor)).map(({ eventId }) => eventId)
		).toEqual(['c', 'd']);
		expect(
			(await loadTimelineEntriesBefore('column', 'key', 2, cursor)).map(({ eventId }) => eventId)
		).toEqual(['a', 'b']);
	});

	test('deletes only selected column indexes and preserves shared event bodies', async () => {
		const source = event('shared');
		await storeTimelineEvents('one', 'old', [source]);
		await storeTimelineEvents('one', 'keep', [source]);
		await storeTimelineEvents('two', 'old', [source]);
		await clearTimelineColumn('one', 'keep');
		expect(await loadTimelineEntries('one', 'old', 10)).toEqual([]);
		expect(await loadTimelineEntries('one', 'keep', 10)).toHaveLength(1);
		await clearTimelineColumn('one');
		expect(await loadTimelineEntries('one', 'keep', 10)).toEqual([]);
		expect(await loadTimelineEntries('two', 'old', 10)).toHaveLength(1);
		expect(await loadEventById(source.id)).toEqual(source);
	});

	test('rolls back event inserts and replacements if the column index write fails', async () => {
		const original = event('existing');
		await storeTimelineEvents('column', 'key', [original]);
		vi.spyOn(sessionCacheDb.table('timelineEvents'), 'bulkPut').mockRejectedValueOnce(
			new Error('index write failed')
		);
		await expect(
			storeTimelineEvents('column', 'key', [{ ...original, content: 'replacement' }, event('new')])
		).rejects.toThrow('index write failed');
		expect(await loadEventById('existing')).toEqual(original);
		expect(await loadEventById('new')).toBeUndefined();
		expect(await loadTimelineEntries('column', 'key', 10)).toHaveLength(1);
	});

	test('resets shared events and every column index together', async () => {
		await storeEvent(event('standalone'));
		await storeTimelineEvents('one', 'key', [event('indexed')]);
		await resetSessionTimelineCache();
		expect(await loadEventsByIds(['standalone', 'indexed'])).toEqual({});
		expect(await sessionCacheDb.table('timelineEvents').count()).toBe(0);
	});
});
