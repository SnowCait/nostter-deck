import { shouldReplaceCurrentEvent } from '@nostter/nostr-protocol';
import { liveQuery } from 'dexie';
import { Contacts } from 'nostr-tools/kinds';
import { createRxBackwardReq, type LazyFilter } from 'rx-nostr';
import type * as Nostr from 'nostr-typedef';
import {
	catchError,
	combineLatest,
	EMPTY,
	from,
	startWith,
	Subscription,
	switchMap,
	type Unsubscribable
} from 'rxjs';
import { getNostrClient } from '$lib/nostr/client';
import { getCachedLatestEvent, putCachedLatestEvent } from '$lib/nostr/latest-event-cache';
import { getNip65ReadRelaysForPubkey } from '$lib/nostr/nip65';
import { normalizePubkey } from '$lib/nostr/pubkeys';
import { defaultRelays, profileRelays } from '$lib/nostr/relays';
import { listCachedProfiles, requestProfiles, type ProfileCacheEntry } from '$lib/nostr/profiles';
import { createMentionCandidates } from '../domain/mention-actions';

type FollowListLoader = (
	pubkey: string,
	relays: string[],
	signal: AbortSignal
) => Promise<Nostr.Event | undefined>;

type MentionCandidateControllerOptions = {
	getProfiles?: () => ProfileCacheEntry[];
	requestProfileMetadata?: (pubkeys: string[], relays: string[]) => void;
	getAccountReadRelays?: (pubkey: string) => Promise<string[]>;
	loadFollowList?: FollowListLoader;
	profileRelayUrls?: string[];
};

const followRequestTimeoutMs = 5_000;

function uniqueRelays(relays: string[]) {
	return [...new Set(relays)];
}

function extractFollowPubkeys(tags: Nostr.Event['tags']) {
	const pubkeys: string[] = [];
	for (const tag of tags) {
		const pubkey = tag[0] === 'p' ? normalizePubkey(tag[1]) : null;
		if (pubkey && !pubkeys.includes(pubkey)) {
			pubkeys.push(pubkey);
		}
	}
	return pubkeys;
}

export function requestLatestFollowList(
	pubkey: string,
	relays: string[],
	signal: AbortSignal
): Promise<Nostr.Event | undefined> {
	return new Promise((resolve) => {
		const request = createRxBackwardReq();
		let latest: Nostr.Event | undefined;
		let subscription: Unsubscribable | null = null;
		let timeoutId: ReturnType<typeof setTimeout> | null = null;
		let finished = false;
		const finish = () => {
			if (finished) {
				return;
			}
			finished = true;
			if (timeoutId) {
				clearTimeout(timeoutId);
			}
			signal.removeEventListener('abort', finish);
			subscription?.unsubscribe();
			resolve(latest);
		};

		if (signal.aborted) {
			finish();
			return;
		}
		signal.addEventListener('abort', finish, { once: true });
		subscription = getNostrClient()
			.use(request)
			.subscribe({
				next: ({ event }) => {
					if (
						event.kind === Contacts &&
						event.pubkey.toLowerCase() === pubkey &&
						shouldReplaceCurrentEvent(event, latest)
					) {
						latest = event;
					}
				},
				error: finish,
				complete: finish
			});
		timeoutId = setTimeout(finish, followRequestTimeoutMs);
		request.emit({ kinds: [Contacts], authors: [pubkey], limit: 1 } as LazyFilter, { relays });
		request.over();
	});
}

export function createMentionCandidateController({
	getProfiles = listCachedProfiles,
	requestProfileMetadata = requestProfiles,
	getAccountReadRelays = getNip65ReadRelaysForPubkey,
	loadFollowList = requestLatestFollowList,
	profileRelayUrls = [...profileRelays]
}: MentionCandidateControllerOptions = {}) {
	let activePubkey = $state<string | null>(null);
	let followedPubkeys = $state<string[]>([]);
	let accountSubscription: Subscription | undefined;

	async function setAccount(pubkey: string | null) {
		const normalizedPubkey = normalizePubkey(pubkey);
		if (normalizedPubkey === activePubkey) {
			return;
		}

		accountSubscription?.unsubscribe();
		accountSubscription = undefined;
		activePubkey = normalizedPubkey;
		followedPubkeys = [];
		if (!normalizedPubkey) {
			return;
		}

		const controller = new AbortController();
		const subscription = new Subscription(() => controller.abort());
		accountSubscription = subscription;
		const accountReadRelays = await getAccountReadRelays(normalizedPubkey).catch(() => []);
		if (subscription.closed) {
			return;
		}
		const relays = uniqueRelays([
			...(accountReadRelays.length > 0 ? accountReadRelays : [...defaultRelays]),
			...profileRelayUrls
		]);
		let appliedEvent: Nostr.Event | undefined;

		function applyEvent(event: Nostr.Event) {
			if (!shouldReplaceCurrentEvent(event, appliedEvent)) {
				return;
			}
			appliedEvent = event;
			const pubkeys = extractFollowPubkeys(event.tags);
			followedPubkeys = pubkeys;
			requestProfileMetadata(pubkeys, relays);
		}

		const cachedEvents = from(
			liveQuery(() => getCachedLatestEvent([normalizedPubkey, Contacts, '']).catch(() => null))
		);
		const relayResult = from(loadFollowList(normalizedPubkey, relays, controller.signal)).pipe(
			switchMap(async (event) => ({
				event,
				stored: event && (await putCachedLatestEvent(event).catch(() => undefined))
			})),
			catchError(() => EMPTY),
			startWith(undefined)
		);
		subscription.add(
			combineLatest([cachedEvents, relayResult]).subscribe(([cached, network]) => {
				if (cached) {
					applyEvent(cached);
				}
				// Let cache observation deliver successful writes and any newer event already stored.
				if (network?.event && (cached === null || !network.stored)) {
					applyEvent(network.event);
				}
			})
		);
	}

	function stop() {
		void setAccount(null);
	}

	return {
		get candidates() {
			return activePubkey ? createMentionCandidates(getProfiles(), followedPubkeys) : [];
		},
		setAccount,
		stop
	};
}
