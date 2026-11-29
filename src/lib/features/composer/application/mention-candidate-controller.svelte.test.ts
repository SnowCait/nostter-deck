import 'fake-indexeddb/auto';
import { Contacts } from 'nostr-tools/kinds';
import type * as Nostr from 'nostr-typedef';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import * as cache from '$lib/nostr/latest-event-cache';
import { defaultRelays } from '$lib/nostr/relays';
import { searchMentionCandidates } from '../domain/mention-actions';
import { createMentionCandidateController } from './mention-candidate-controller.svelte';

const { cacheSubscriptions } = vi.hoisted(() => ({
	cacheSubscriptions: [] as { closed: boolean }[]
}));

vi.mock('dexie', async (importOriginal) => {
	const dexie = await importOriginal<typeof import('dexie')>();
	return {
		...dexie,
		liveQuery: (...args: Parameters<typeof dexie.liveQuery>) => {
			const observable = dexie.liveQuery(...args);
			const subscribe = observable.subscribe.bind(observable);
			observable.subscribe = ((...subscribeArgs: Parameters<typeof subscribe>) => {
				const subscription = subscribe(...subscribeArgs);
				cacheSubscriptions.push(subscription);
				return subscription;
			}) as typeof observable.subscribe;
			return observable;
		}
	};
});

const accountA = 'a'.repeat(64);
const accountB = 'b'.repeat(64);
const followedA = 'c'.repeat(64);
const followedB = 'd'.repeat(64);
const uncachedPubkey = 'e'.repeat(64);

function event(id: string, patch: Partial<Nostr.Event> = {}): Nostr.Event {
	return {
		id,
		pubkey: accountA,
		created_at: 100,
		kind: Contacts,
		tags: [],
		content: '',
		sig: '0'.repeat(128),
		...patch
	};
}

let controller: ReturnType<typeof createMentionCandidateController>;

beforeEach(async () => {
	cacheSubscriptions.length = 0;
	await cache.resetPersistentLatestEventCacheForTests();
});

afterEach(async () => {
	controller.stop();
	vi.restoreAllMocks();
	await cache.deletePersistentLatestEventCacheForTests();
});

describe('mention candidate controller', () => {
	test('updates candidates and follow priority as follow lists are saved', async () => {
		const requestProfileMetadata = vi.fn();
		const initial = event('1'.repeat(64));
		const loadFollowList = vi.fn(async () => initial);
		controller = createMentionCandidateController({
			getProfiles: () => [
				{ pubkey: followedA, profile: { name: 'Amy', customEmojis: [] } },
				{ pubkey: followedB, profile: { name: 'Ann', customEmojis: [] } }
			],
			requestProfileMetadata,
			getAccountReadRelays: async () => [],
			loadFollowList,
			profileRelayUrls: ['wss://profiles.example/']
		});

		await controller.setAccount(accountA);
		const relays = [...defaultRelays, 'wss://profiles.example/'];
		expect(loadFollowList).toHaveBeenCalledExactlyOnceWith(
			accountA,
			relays,
			expect.any(AbortSignal)
		);
		await vi.waitFor(async () =>
			expect(await cache.getCachedLatestEvent([accountA, Contacts, ''])).toEqual(initial)
		);
		const search = () =>
			searchMentionCandidates(controller.candidates, 'a').map(({ pubkey }) => pubkey);
		expect(search()).toEqual([followedA, followedB]);

		await cache.putCachedLatestEvent(
			event('2'.repeat(64), {
				created_at: 101,
				tags: [
					['p', followedB.toUpperCase()],
					['p', followedB],
					['p', uncachedPubkey],
					['p', 'bad'],
					['e', followedA]
				]
			})
		);
		await vi.waitFor(() => expect(search().slice(0, 2)).toEqual([followedB, followedA]));
		expect(controller.candidates).toContainEqual(
			expect.objectContaining({ pubkey: uncachedPubkey, isFollowing: true, hasProfile: false })
		);
		expect(requestProfileMetadata).toHaveBeenLastCalledWith([followedB, uncachedPubkey], relays);

		await cache.putCachedLatestEvent(event('3'.repeat(64), { created_at: 102 }));
		await vi.waitFor(() => expect(search()).toEqual([followedA, followedB]));
		expect(controller.candidates).toHaveLength(2);
		expect(controller.candidates.every(({ isFollowing }) => !isFollowing)).toBe(true);
	});

	test('keeps the newer cached follow list when the initial relay request returns an older event', async () => {
		const { promise, resolve } = Promise.withResolvers<Nostr.Event>();
		const write = vi.spyOn(cache, 'putCachedLatestEvent');
		const requestProfileMetadata = vi.fn();
		controller = createMentionCandidateController({
			getProfiles: () => [],
			requestProfileMetadata,
			getAccountReadRelays: async () => [],
			loadFollowList: () => promise
		});
		await controller.setAccount(accountA);
		await cache.putCachedLatestEvent(
			event('2'.repeat(64), {
				created_at: 101,
				tags: [['p', followedB]]
			})
		);
		const relayEvent = event('1'.repeat(64), { tags: [['p', followedA]] });
		resolve(relayEvent);
		await vi.waitFor(() => expect(write).toHaveBeenLastCalledWith(relayEvent));
		await expect(write.mock.results[1].value).resolves.toBe('ignored');
		await vi.waitFor(() =>
			expect(controller.candidates.map(({ pubkey }) => pubkey)).toEqual([followedB])
		);
		expect(requestProfileMetadata).toHaveBeenCalledExactlyOnceWith([followedB], expect.any(Array));
	});

	test.each(['read', 'write'] as const)(
		'uses the initial relay result when cache %s fails',
		async (operation) => {
			const error = Object.assign(new Error('Cache unavailable'), { name: 'DatabaseClosedError' });
			if (operation === 'read') {
				vi.spyOn(cache, 'getCachedLatestEvent').mockRejectedValue(error);
			} else {
				vi.spyOn(cache, 'putCachedLatestEvent').mockRejectedValue(error);
			}
			controller = createMentionCandidateController({
				getProfiles: () => [],
				requestProfileMetadata: vi.fn(),
				getAccountReadRelays: async () => [],
				loadFollowList: async () => event('1'.repeat(64), { tags: [['p', followedA]] })
			});
			await controller.setAccount(accountA);
			await vi.waitFor(() =>
				expect(controller.candidates.map(({ pubkey }) => pubkey)).toEqual([followedA])
			);
		}
	);

	test('ignores the old account after switching and unsubscribes on logout and stop', async () => {
		const { promise, resolve } = Promise.withResolvers<Nostr.Event>();
		const loadFollowList = vi.fn((pubkey: string) =>
			pubkey === accountA ? promise : Promise.resolve(undefined)
		);
		const requestProfileMetadata = vi.fn();
		const read = vi.spyOn(cache, 'getCachedLatestEvent');
		controller = createMentionCandidateController({
			getProfiles: () => [],
			requestProfileMetadata,
			getAccountReadRelays: async () => ['wss://read.example/'],
			loadFollowList,
			profileRelayUrls: []
		});
		await controller.setAccount(accountA);
		await vi.waitFor(() => expect(read).toHaveBeenCalledWith([accountA, Contacts, '']));
		expect(cacheSubscriptions).toHaveLength(1);
		expect(cacheSubscriptions[0].closed).toBe(false);
		await controller.setAccount(accountB);
		expect(cacheSubscriptions[0].closed).toBe(true);
		expect(cacheSubscriptions).toHaveLength(2);
		expect(cacheSubscriptions[1].closed).toBe(false);
		resolve(event('1'.repeat(64), { tags: [['p', followedA]] }));
		await cache.putCachedLatestEvent(event('2'.repeat(64), { tags: [['p', uncachedPubkey]] }));
		await cache.putCachedLatestEvent(
			event('3'.repeat(64), {
				pubkey: accountB,
				tags: [['p', followedB]]
			})
		);
		await vi.waitFor(() =>
			expect(controller.candidates.map(({ pubkey }) => pubkey)).toEqual([followedB])
		);
		expect(requestProfileMetadata).toHaveBeenCalledExactlyOnceWith(
			[followedB],
			['wss://read.example/']
		);
		expect(read.mock.calls.filter(([key]) => key[0] === accountA)).toHaveLength(1);

		await controller.setAccount(null);
		expect(cacheSubscriptions[1].closed).toBe(true);
		expect(controller.candidates).toEqual([]);
		await controller.setAccount(accountB);
		await vi.waitFor(() =>
			expect(controller.candidates.map(({ pubkey }) => pubkey)).toEqual([followedB])
		);
		expect(cacheSubscriptions).toHaveLength(3);
		expect(cacheSubscriptions[2].closed).toBe(false);
		controller.stop();
		expect(cacheSubscriptions[2].closed).toBe(true);
		expect(controller.candidates).toEqual([]);
	});
});
