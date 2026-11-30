import 'fake-indexeddb/auto';
import * as protocol from '@nostter/nostr-protocol';
import { Contacts, Followsets, ShortTextNote } from 'nostr-tools/kinds';
import type * as Nostr from 'nostr-typedef';
import type { createRxBackwardReq, LazyFilter, MessagePacket } from 'rx-nostr';
import { Observable, Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { NostrFilter } from './filters';
import * as cache from './latest-event-cache';
import { profileRelays } from './relays';
import { startCustomTimelineSubscription } from './timeline';

const { use } = vi.hoisted(() => ({ use: vi.fn() }));
vi.mock('@nostter/nostr-protocol', { spy: true });
vi.mock('./client', () => ({
	getNostrClient: () => ({
		use,
		createAllMessageObservable: () => messages
	})
}));
vi.mock('./profiles', () => ({ requestProfiles: vi.fn() }));

const owner = 'a'.repeat(64);
const first = 'b'.repeat(64);
const second = 'c'.repeat(64);
const third = 'd'.repeat(64);
const relay = 'wss://timeline.example/';
const listKey = [owner, Followsets, 'favorites'] as const;
const followListFilter = { authors: `${Contacts}:${owner}:`, kinds: [ShortTextNote] };
const listFilter = {
	authors: `${Followsets}:${owner}:favorites`,
	kinds: [ShortTextNote]
};

const messages = new Subject<MessagePacket>();

type RelayRequest = {
	subId: string;
	strategy: string;
	filters: LazyFilter[];
	relays: string[] | undefined;
	packets: Subject<{ event: Nostr.Event }>;
	closed: boolean;
};

const requests: RelayRequest[] = [];
const stops: (() => void)[] = [];

function event(id: string, patch: Partial<Nostr.Event>): Nostr.Event {
	return {
		id: id.repeat(64),
		pubkey: owner,
		created_at: 100,
		kind: Contacts,
		tags: [],
		content: '',
		sig: '0'.repeat(128),
		...patch
	};
}

function followList(id: string, authors: string[], createdAt = 100) {
	return event(id, { created_at: createdAt, tags: authors.map((author) => ['p', author]) });
}

function addressableList(id: string, authors: string[], createdAt = 100) {
	return event(id, {
		kind: Followsets,
		created_at: createdAt,
		tags: [['d', 'favorites'], ...authors.map((author) => ['p', author])]
	});
}

function start(filters: NostrFilter[], relays = [relay]) {
	const onEvent = vi.fn();
	const onInitialPreview = vi.fn();
	const onLoadingChange = vi.fn();
	const onHistoryChange = vi.fn();
	const onError = vi.fn();
	const subscription = startCustomTimelineSubscription({
		filters,
		relays: { type: 'custom', urls: relays },
		onEvent,
		onInitialPreview,
		onLoadingChange,
		onHistoryChange,
		onReferencedEvent: vi.fn(),
		onReferencedEventUnavailable: vi.fn(),
		onError
	});
	stops.push(subscription.stop);
	return { ...subscription, onEvent, onInitialPreview, onLoadingChange, onHistoryChange, onError };
}

function postRequests() {
	return requests.filter(({ filters }) =>
		filters.some(({ kinds }) => kinds?.includes(ShortTextNote))
	);
}

function answer(request: RelayRequest, ...events: Nostr.Event[]) {
	for (const event of events) {
		request.packets.next({ event });
	}
	request.packets.complete();
}

beforeEach(async () => {
	await cache.resetPersistentLatestEventCacheForTests();
	requests.length = 0;
	use.mockImplementation(
		(request: ReturnType<typeof createRxBackwardReq>, scope?: { on: { relays: string[] } }) =>
			new Observable<{ event: Nostr.Event }>((subscriber) => {
				const packets = new Subject<{ event: Nostr.Event }>();
				const response = packets.subscribe(subscriber);
				const emitted = request.getReqPacketObservable().subscribe(({ filters, relays }) => {
					const sent = {
						strategy: request.strategy,
						subId: `${request.rxReqId}:0`,
						filters,
						relays: relays ?? scope?.on.relays,
						packets,
						closed: false
					};
					requests.push(sent);
					response.add(() => {
						sent.closed = true;
					});
				});
				return () => {
					emitted.unsubscribe();
					response.unsubscribe();
				};
			})
	);
});

afterEach(async () => {
	for (const stop of stops.splice(0)) {
		stop();
	}
	vi.useRealTimers();
	vi.restoreAllMocks();
	await cache.deletePersistentLatestEventCacheForTests();
});

test('applies the same initial limit to every filter and omits it from live requests', () => {
	start([
		{ kinds: [ShortTextNote], search: 'nostter', since: 10 },
		{ kinds: [ShortTextNote], authors: [first] }
	]);
	const [live, initial] = postRequests();
	const boundary = initial.filters[0].until;
	expect(boundary).toEqual(expect.any(Number));
	expect(initial.filters).toEqual([
		{ kinds: [ShortTextNote], search: 'nostter', since: 10, until: boundary, limit: 20 },
		{ kinds: [ShortTextNote], authors: [first], until: boundary, limit: 20 }
	]);
	expect(live.filters).toEqual([
		{ kinds: [ShortTextNote], search: 'nostter', since: boundary },
		{ kinds: [ShortTextNote], authors: [first], since: boundary }
	]);
});

describe('timeline author sources', () => {
	test('opens a timeline from a cached follow list before the relay responds and updates both post phases', async () => {
		await cache.putCachedLatestEvent(followList('1', [first]));
		const { onEvent, onLoadingChange } = start([followListFilter]);
		const source = requests[0];
		expect(source.filters).toEqual([{ kinds: [Contacts], authors: [owner], limit: 1 }]);
		expect(source.relays).toEqual([relay, ...profileRelays]);

		await vi.waitFor(() => expect(postRequests()).toHaveLength(2));
		const [oldLive, oldInitial] = postRequests();
		expect(source.closed).toBe(false);
		expect(oldInitial.filters).toEqual([
			{ kinds: [ShortTextNote], authors: [first, owner], limit: 20, until: expect.any(Number) }
		]);
		const earlierPost = event('4', { kind: ShortTextNote, pubkey: first });
		answer(oldInitial, earlierPost);
		await vi.waitFor(() => expect(onLoadingChange).toHaveBeenLastCalledWith(false));

		answer(source, followList('2', [second], 101));
		await vi.waitFor(() => expect(postRequests()).toHaveLength(4));
		expect(oldLive.closed).toBe(true);
		const [, , nextLive, nextInitial] = postRequests();
		const boundary = oldInitial.filters[0].until;
		expect(nextInitial.filters).toEqual([
			{ kinds: [ShortTextNote], authors: [second, owner], limit: 20, until: boundary }
		]);
		expect(nextLive.filters).toEqual([
			{ kinds: [ShortTextNote], authors: [second, owner], since: boundary }
		]);
		const fetchedPost = event('5', { kind: ShortTextNote, pubkey: second });
		const livePost = event('6', { kind: ShortTextNote, pubkey: second });
		expect(onLoadingChange).toHaveBeenLastCalledWith(true);
		nextInitial.packets.next({ event: fetchedPost });
		nextLive.packets.next({ event: livePost });
		expect(onLoadingChange).toHaveBeenLastCalledWith(true);
		answer(nextInitial);
		await vi.waitFor(() => expect(onLoadingChange).toHaveBeenLastCalledWith(false));
		expect(onEvent.mock.calls).toEqual([
			[earlierPost, { phase: 'initial' }],
			[livePost, { phase: 'live' }],
			[fetchedPost, { phase: 'initial' }]
		]);
		expect(onLoadingChange.mock.calls).toEqual([[true], [false], [true], [false]]);
		expect(requests.filter(({ filters }) => filters[0].kinds?.includes(Contacts))).toEqual([
			source
		]);
	});

	test('uses the addressable source received before the deadline and keeps watching the cache', async () => {
		vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
		start([listFilter]);
		const source = requests[0];
		expect(source.filters).toEqual([
			{ authors: [owner], kinds: [Followsets], '#d': ['favorites'], limit: 1 }
		]);
		expect(source.relays).toEqual([relay]);
		expect(postRequests()).toHaveLength(0);

		const matching = addressableList('1', [first]);
		const otherList = event('2', {
			kind: Followsets,
			created_at: 101,
			tags: [
				['d', 'other'],
				['p', second]
			]
		});
		source.packets.next({ event: matching });
		source.packets.next({ event: otherList });
		await vi.advanceTimersByTimeAsync(9_999);
		expect(source.closed).toBe(false);
		expect(postRequests()).toHaveLength(0);
		await vi.advanceTimersByTimeAsync(1);
		expect(source.closed).toBe(true);
		await vi.waitFor(() => expect(postRequests()).toHaveLength(2));
		expect(postRequests().every(({ filters }) => filters[0].authors?.[0] === first)).toBe(true);
		await expect(cache.getCachedLatestEvent([...listKey])).resolves.toEqual(matching);

		await cache.putCachedLatestEvent(addressableList('3', [second], 102));
		await vi.waitFor(() => expect(postRequests()).toHaveLength(4));
		expect(postRequests()[2].filters[0].authors).toEqual([second]);
	});

	test('keeps the subscription when a newer cached event has the same authors', async () => {
		const cached = followList('1', [first, second]);
		await cache.putCachedLatestEvent(cached);
		const compare = vi.spyOn(protocol, 'shouldReplaceCurrentEvent');
		start([followListFilter]);
		await vi.waitFor(() => expect(postRequests()).toHaveLength(2));
		const [live] = postRequests();

		const equivalent = followList('2', [second, first.toUpperCase(), second], 101);
		await cache.putCachedLatestEvent(equivalent);
		// Both the cache write and the timeline compare the new event with the previous event.
		await vi.waitFor(() =>
			expect(
				compare.mock.calls.filter(
					([next, previous]) => next.id === equivalent.id && previous?.id === cached.id
				)
			).toHaveLength(2)
		);
		expect(postRequests()).toHaveLength(2);
		expect(live.closed).toBe(false);
	});

	test('updates timelines sharing a cached source and stops watching when a timeline ends', async () => {
		await cache.putCachedLatestEvent(followList('1', [first]));
		const read = vi.spyOn(cache, 'getCachedLatestEvent');
		const firstTimeline = start([followListFilter]);
		start([followListFilter]);
		await vi.waitFor(() => expect(postRequests()).toHaveLength(4));
		const originalRequests = postRequests();

		await cache.putCachedLatestEvent(followList('2', [second], 101));
		await vi.waitFor(() => expect(postRequests()).toHaveLength(8));
		expect(originalRequests.every(({ closed }) => closed)).toBe(true);
		expect(
			postRequests()
				.slice(4)
				.map(({ filters }) => filters[0].authors)
		).toEqual(Array.from({ length: 4 }, () => [second, owner]));

		firstTimeline.stop();
		read.mockClear();
		await cache.putCachedLatestEvent(followList('3', [third], 102));
		await vi.waitFor(() => expect(postRequests()).toHaveLength(10));
		expect(read).toHaveBeenCalledExactlyOnceWith([owner, Contacts, '']);
	});

	test('uses the event saved by a concurrent writer when it supersedes the relay result', async () => {
		await cache.putCachedLatestEvent(followList('1', [first]));
		start([followListFilter]);
		await vi.waitFor(() => expect(postRequests()).toHaveLength(2));

		await cache.putCachedLatestEvent(followList('3', [third], 102));
		answer(requests[0], followList('2', [second], 101));
		await vi.waitFor(() => expect(postRequests()).toHaveLength(4));
		expect(
			postRequests()
				.slice(2)
				.map(({ filters }) => filters[0].authors)
		).toEqual([
			[third, owner],
			[third, owner]
		]);
	});

	test('keeps the cached live subscription when the refresh fails and initial posts are empty', async () => {
		await cache.putCachedLatestEvent(addressableList('1', [first]));
		const { onEvent, onLoadingChange } = start([listFilter]);
		await vi.waitFor(() => expect(postRequests()).toHaveLength(2));
		const [live, initial] = postRequests();
		answer(initial);
		await Promise.resolve();
		expect(onLoadingChange.mock.calls).toEqual([[true], [false]]);

		requests[0].packets.error(new Error('Relay unavailable'));
		const post = event('4', { kind: ShortTextNote, pubkey: first });
		live.packets.next({ event: post });
		expect(onEvent).toHaveBeenCalledExactlyOnceWith(post, { phase: 'live' });
		expect(live.closed).toBe(false);
	});

	test('stops only the affected filters when an addressable source becomes empty', async () => {
		await cache.putCachedLatestEvent(followList('1', [first]));
		await cache.putCachedLatestEvent(addressableList('2', [second]));
		start([
			{ kinds: [ShortTextNote], authors: [third] },
			followListFilter,
			listFilter,
			{ ...listFilter, '#t': ['favorites'] }
		]);
		const directInitial = postRequests().find(({ strategy }) => strategy === 'backward')!;
		expect(directInitial.filters).toHaveLength(1);
		await vi.waitFor(() => expect(postRequests().at(-1)?.filters).toHaveLength(4));
		const initial = postRequests().at(-1)!;
		expect(directInitial.closed).toBe(true);
		const live = postRequests().filter(({ strategy }) => strategy === 'forward');
		const listLive = live.find(({ filters }) => filters[0].authors?.includes(second))!;

		await cache.putCachedLatestEvent(addressableList('3', [], 101));
		await vi.waitFor(() => expect(postRequests()).toHaveLength(7));
		expect(initial.closed).toBe(true);
		expect(listLive.closed).toBe(true);
		expect(live.filter((request) => request !== listLive).every(({ closed }) => !closed)).toBe(
			true
		);
		expect(postRequests().at(-1)?.filters).toHaveLength(2);
	});

	test('ends loading when an uncached author source returns no event', async () => {
		const { onLoadingChange } = start([listFilter]);
		answer(requests[0]);
		await vi.waitFor(() => expect(onLoadingChange.mock.calls).toEqual([[true], [false]]));
		expect(postRequests()).toHaveLength(0);
	});

	test.each(['DatabaseClosedError', 'AbortError', 'write failure'])(
		'uses the relay event and finishes loading after cache %s',
		async (failure) => {
			const read = vi.spyOn(cache, 'getCachedLatestEvent');
			const write = vi.spyOn(cache, 'putCachedLatestEvent');
			if (failure === 'write failure') {
				write.mockRejectedValue(new Error('Write failed'));
			} else {
				const error = new Error('Read failed');
				error.name = failure;
				read.mockRejectedValue(error);
			}
			const { onLoadingChange } = start([listFilter]);
			await vi.waitFor(() => expect(read).toHaveBeenCalled());
			if (failure === 'write failure') {
				await expect(read.mock.results[0].value).resolves.toBeUndefined();
			}
			answer(requests[0], addressableList('3', [third]));

			await vi.waitFor(() => expect(postRequests()).toHaveLength(2));
			if (failure !== 'write failure') {
				await expect(write.mock.results[0].value).resolves.toBe('inserted');
			}
			expect(postRequests().map(({ filters }) => filters[0].authors)).toEqual([[third], [third]]);
			answer(postRequests().find(({ strategy }) => strategy === 'backward')!);
			await Promise.resolve();
			expect(onLoadingChange.mock.calls).toEqual([[true], [false]]);
		}
	);

	test('ignores pending cache and relay results after stopping', async () => {
		const pendingRead = Promise.withResolvers<Nostr.Event<typeof Contacts>>();
		const read = vi.spyOn(cache, 'getCachedLatestEvent').mockReturnValueOnce(pendingRead.promise);
		const write = vi.spyOn(cache, 'putCachedLatestEvent');
		const { stop, onEvent, onLoadingChange } = start([followListFilter]);
		await vi.waitFor(() => expect(read).toHaveBeenCalledExactlyOnceWith([owner, Contacts, '']));
		answer(requests[0], followList('2', [second], 101));
		await vi.waitFor(() => expect(write).toHaveBeenCalledOnce());
		await write.mock.results[0].value;
		stop();
		pendingRead.resolve(followList('1', [first]) as Nostr.Event<typeof Contacts>);
		await pendingRead.promise;
		await new Promise<void>((resolve) => setImmediate(resolve));
		expect(postRequests()).toHaveLength(0);
		expect(onEvent).not.toHaveBeenCalled();
		expect(onLoadingChange.mock.calls).toEqual([[true]]);
	});
});

describe('timeline history', () => {
	function finishHistory(request: RelayRequest, ...events: Nostr.Event[]) {
		answer(request, ...events);
		for (const from of request.relays ?? []) {
			messages.next({
				type: 'EOSE',
				from,
				subId: request.subId,
				message: ['EOSE', request.subId]
			});
		}
	}

	test.each([true, false])(
		'distinguishes an empty initial result at the deadline with successful relay=%s',
		async (hasEose) => {
			vi.useFakeTimers();
			const { onError, onLoadingChange } = start(
				[{ kinds: [ShortTextNote] }],
				[relay, 'wss://second.example/']
			);
			const [, initial] = postRequests();
			if (hasEose) {
				messages.next({
					type: 'EOSE',
					from: relay,
					subId: initial.subId,
					message: ['EOSE', initial.subId]
				});
			}
			await vi.advanceTimersByTimeAsync(10_000);
			expect(onLoadingChange).toHaveBeenLastCalledWith(false);
			expect(onError).toHaveBeenLastCalledWith(
				hasEose ? null : expect.stringContaining('Relay error')
			);
		}
	);

	test('keeps received posts at each backward deadline while live requests continue', async () => {
		vi.useFakeTimers();
		const { loadOlder, onEvent, onHistoryChange } = start([{ kinds: [ShortTextNote] }]);
		const [live, initial] = postRequests();
		const first = event('1', { kind: ShortTextNote, created_at: 120 });
		const second = event('2', { kind: ShortTextNote, created_at: 110 });
		initial.packets.next({ event: first });
		await vi.advanceTimersByTimeAsync(9_999);
		initial.packets.next({ event: second });
		expect(initial.closed).toBe(false);

		await vi.advanceTimersByTimeAsync(1);
		expect(initial.closed).toBe(true);
		expect(onEvent.mock.calls).toEqual([
			[first, { phase: 'initial' }],
			[second, { phase: 'initial' }]
		]);
		expect(onHistoryChange).toHaveBeenLastCalledWith('ready');

		const storePage = vi.fn(async () => {});
		loadOlder(100, storePage);
		const history = postRequests().at(-1)!;
		expect(history.filters[0].until).toBe(second.created_at);
		const older = event('3', { kind: ShortTextNote, created_at: 100 });
		await vi.advanceTimersByTimeAsync(9_999);
		history.packets.next({ event: older });
		expect(storePage).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		expect(history.closed).toBe(true);
		expect(storePage).toHaveBeenCalledExactlyOnceWith([older], expect.any(AbortSignal));
		expect(onHistoryChange).toHaveBeenLastCalledWith('ready');

		const newest = event('4', { kind: ShortTextNote });
		expect(live.closed).toBe(false);
		live.packets.next({ event: newest });
		expect(onEvent).toHaveBeenLastCalledWith(newest, { phase: 'live' });
	});

	test('caps each combined backward page in event order and advances only to adopted events', async () => {
		const filters = [{ kinds: [ShortTextNote] }, { kinds: [ShortTextNote], authors: [first] }];
		const { loadOlder, onEvent, onHistoryChange, onInitialPreview } = start(filters, [
			relay,
			'wss://second.example/'
		]);
		const [live, initial] = postRequests();
		function posts(count: number, timestamp: number, offset: number) {
			return Array.from({ length: count }, (_, index) =>
				event('', {
					id: (offset + index).toString(16).padStart(64, '0'),
					kind: ShortTextNote,
					created_at: timestamp - Math.floor(index / 2)
				})
			);
		}

		const boundary = Number(initial.filters[0].until);
		const initialPosts = posts(25, boundary, 1);
		initial.packets.next({ event: initialPosts[0] });
		const livePost = posts(1, boundary + 10, 300)[0];
		live.packets.next({ event: livePost });
		live.packets.next({ event: initialPosts[0] });
		expect(onEvent.mock.calls).toEqual([
			[livePost, { phase: 'live' }],
			[initialPosts[0], { phase: 'live' }]
		]);
		const storePage = vi.fn<(events: Nostr.Event[]) => Promise<void>>(async () => {});
		initial.packets.next({ event: initialPosts[24] });
		await vi.waitFor(() =>
			expect(onInitialPreview).toHaveBeenLastCalledWith([initialPosts[0], initialPosts[24]])
		);
		for (const post of initialPosts.slice(1, 24).toReversed()) {
			initial.packets.next({ event: post });
		}
		await vi.waitFor(() =>
			expect(onInitialPreview).toHaveBeenLastCalledWith(initialPosts.slice(0, 20))
		);
		expect(onEvent).toHaveBeenCalledTimes(2);
		loadOlder(100, storePage);
		expect(postRequests()).toHaveLength(2);

		finishHistory(initial);
		await vi.waitFor(() => expect(onHistoryChange).toHaveBeenLastCalledWith('ready'));
		expect(onEvent.mock.calls.slice(2).map(([event]) => event)).toEqual(
			initialPosts.slice(0, 20).filter((event) => event !== initialPosts[0])
		);

		expect(onInitialPreview).toHaveBeenLastCalledWith([], true);
		loadOlder(100, storePage);
		const history = postRequests().at(-1)!;
		expect(history.filters).toEqual(
			filters.map((filter) => ({ ...filter, until: boundary - 9, limit: 100 }))
		);
		const olderPosts = posts(125, boundary - 10, 100);
		finishHistory(history, ...olderPosts.toReversed(), olderPosts[0], initialPosts[24]);
		await vi.waitFor(() => expect(onHistoryChange).toHaveBeenLastCalledWith('ready'));
		expect(storePage.mock.calls[0][0]).toEqual(
			[...olderPosts.slice(0, 100), initialPosts[24]]
				.sort(
					(left, right) => right.created_at - left.created_at || left.id.localeCompare(right.id)
				)
				.slice(0, 100)
		);
		loadOlder(100, storePage);
		expect(
			postRequests()
				.at(-1)
				?.filters.every(({ until }) => until === boundary - 59)
		).toBe(true);
	});

	test('uses the resolved authors and original filter bounds and cancels stale history', async () => {
		await cache.putCachedLatestEvent(followList('1', [first]));
		const filter = { ...followListFilter, since: 80, until: 120 };
		const { loadOlder, onHistoryChange, stop } = start([filter]);
		await vi.waitFor(() => expect(postRequests()).toHaveLength(2));
		const [live, initial] = postRequests();
		const newest = event('3', { kind: ShortTextNote, pubkey: first, created_at: 110 });
		answer(initial, newest);
		await Promise.resolve();
		expect(onHistoryChange).toHaveBeenLastCalledWith('ready');

		const storePage = vi.fn(async () => {});
		loadOlder(100, storePage);
		const history = postRequests().at(-1)!;
		expect(history).toMatchObject({
			strategy: 'backward',
			relays: [relay],
			filters: [{ ...filter, authors: [first, owner], until: 110, limit: 100 }]
		});
		expect(onHistoryChange).toHaveBeenLastCalledWith('loading');
		expect(live.closed).toBe(false);

		await cache.putCachedLatestEvent(followList('2', [second], 101));
		await vi.waitFor(() => expect(history.closed).toBe(true));
		finishHistory(history, newest);
		const [, , , nextInitial] = postRequests();
		answer(nextInitial);
		await Promise.resolve();
		loadOlder(100, storePage);
		const nextHistory = postRequests().at(-1)!;
		expect(nextHistory.filters[0]).toMatchObject({ authors: [second, owner], until: 120 });

		stop();
		expect(nextHistory.closed).toBe(true);
		finishHistory(nextHistory, newest);
		expect(storePage).not.toHaveBeenCalled();
	});
});
