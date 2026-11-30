import { shouldReplaceCurrentEvent } from '@nostter/nostr-protocol';
import { liveQuery } from 'dexie';
import { Contacts, isAddressableKind, Reaction, Repost } from 'nostr-tools/kinds';
import {
	compareEvents,
	createRxBackwardReq,
	createRxForwardReq,
	createUniq,
	now,
	uniq,
	type EventPacket,
	type LazyFilter
} from 'rx-nostr';
import type * as Nostr from 'nostr-typedef';
import {
	asapScheduler,
	catchError,
	combineLatest,
	EMPTY,
	filter,
	from,
	ignoreElements,
	observeOn,
	reduce,
	scan,
	startWith,
	Subscription,
	switchMap,
	take,
	takeUntil,
	tap,
	timer
} from 'rxjs';
import type { NostrFilter } from '$lib/nostr/filters';
import type { RelaySelection } from '$lib/nostr/relays';
import { expandAddressAuthors, getFilterAuthorAddress, type AuthorAddress } from './filters';
import { getNostrClient } from './client';
import { getCachedLatestEvent, putCachedLatestEvent } from './latest-event-cache';
import { getLatestEventKey, type LatestEventKey } from './latest-event-order';
import { requestProfiles } from './profiles';
import { getLastEventTag } from './posts';
import { getVerifiedEmbeddedRepostedEvent } from './reposts';
import { combineRelays, normalizeRelay, profileRelays, resolveRelaySelection } from './relays';

export type TimelineEventPhase = 'initial' | 'live';
export type TimelineHistoryStatus = 'unavailable' | 'ready' | 'loading' | 'failed';

const timelineInitialLimit = 20;
// rx-nostr v3 can reset the EOSE timeout on events from other requests.
// Verify the fix when upgrading to v4, then remove this limit.
const backwardRequestTimeoutMs = 10_000;

type CustomTimelineSubscriptionOptions = {
	filters: NostrFilter[];
	relays: RelaySelection;
	getAdditionalReferenceTags?: (event: Nostr.Event) => string[][];
	onInitialPreview?: (events: Nostr.Event[], committed?: boolean) => void;
	onEvent: (event: Nostr.Event, meta: { phase: TimelineEventPhase }) => void;
	onReferencedEvent: (referenceEventId: string, event: Nostr.Event) => void;
	onReferencedEventUnavailable: (referenceEventId: string) => void;
	onLoadingChange: (isLoading: boolean) => void;
	onHistoryChange?: (status: TimelineHistoryStatus) => void;
	onError: (message: string | null) => void;
};

export function startCustomTimelineSubscription({
	filters,
	relays,
	getAdditionalReferenceTags,
	onInitialPreview,
	onEvent,
	onReferencedEvent,
	onReferencedEventUnavailable,
	onLoadingChange,
	onHistoryChange,
	onError
}: CustomTimelineSubscriptionOptions) {
	const relayUrls = resolveRelaySelection(relays);
	const profileRelayUrls = combineRelays(relayUrls, [...profileRelays]);
	const rxNostr = getNostrClient();
	const subscriptionBoundary = now();
	const subscriptions = new Subscription();
	const historicalIds = new Set<string>();
	const requestedDetails = new Set<string>();
	const [uniqueLiveEvents, liveIds] = createUniq<EventPacket, string>((packet) => packet.event.id);
	const activeFilters = new Set<NostrFilter[]>();
	const relayScope = { on: { relays: relayUrls } };
	let historyUntil = subscriptionBoundary;
	let initialRequest: Subscription | undefined;
	let historyRequest: Subscription | undefined;
	let pendingSources = 0;
	let isLoading = false;

	function setLoading(nextIsLoading: boolean) {
		if (subscriptions.closed || isLoading === nextIsLoading) {
			return;
		}

		isLoading = nextIsLoading;
		onLoadingChange(nextIsLoading);
	}

	function trackSourceResolution() {
		pendingSources += 1;
		return () => {
			pendingSources -= 1;
			if (pendingSources === 0 && !subscriptions.closed) {
				if (initialRequest?.closed) {
					setLoading(false);
				}
				refreshHistory();
			}
		};
	}

	function getBackwardFilters(until: number, limit: number): LazyFilter[] {
		return [...activeFilters].flat().flatMap((filter) => {
			const end = typeof filter.until === 'number' ? Math.min(until, filter.until) : until;
			const since = typeof filter.since === 'number' ? filter.since : 0;
			return end < since || end < 0 ? [] : [{ ...filter, until: end, limit } as LazyFilter];
		});
	}

	function collectBackward(
		work: Subscription,
		filters: LazyFilter[],
		limit: number,
		excludeKnown: boolean,
		onResult: (events: Nostr.Event[], received: boolean, failed: boolean) => void,
		onPreview?: (events: Nostr.Event[]) => void
	) {
		const requestName = crypto.randomUUID();
		const request = createRxBackwardReq(requestName);
		let receivedEose = false;
		work.add(
			rxNostr.createAllMessageObservable().subscribe((packet) => {
				// rx-nostr prefixes wire subscription IDs with the supplied request name.
				if (packet.type === 'EOSE' && packet.subId.startsWith(requestName)) {
					receivedEose = true;
				}
			})
		);
		function selectEvents(events: Nostr.Event[]) {
			return events
				.filter(
					(event) => !excludeKnown || (!historicalIds.has(event.id) && !liveIds.has(event.id))
				)
				.sort((left, right) => compareEvents(right, left))
				.slice(0, limit);
		}

		let received: Nostr.Event[] = [];
		work.add(
			rxNostr
				.use(request, relayScope)
				.pipe(
					takeUntil(timer(backwardRequestTimeoutMs)),
					uniq(),
					scan((events, { event }) => {
						if (onPreview) {
							return selectEvents([...events, event]);
						}
						events.push(event);
						return events;
					}, [] as Nostr.Event[]),
					tap((events) => {
						if (onPreview && events.some((event, index) => event !== received[index])) {
							onPreview(events);
						}
						received = events;
					}),
					ignoreElements(),
					// The internal completion can precede delivery of the last raw EOSE.
					observeOn(asapScheduler)
				)
				.subscribe({
					complete: () => {
						onResult(
							onPreview ? received : selectEvents(received),
							received.length > 0,
							received.length === 0 && !receivedEose
						);
					}
				})
		);
		request.emit(filters);
		request.over();
	}

	function startTimelineFilters(nextFilters: NostrFilter[]) {
		if (nextFilters.length === 0) {
			restartInitialRequest();
			return;
		}

		const group = new Subscription();
		subscriptions.add(group);
		activeFilters.add(nextFilters);
		group.add(() => activeFilters.delete(nextFilters));
		const liveReq = createRxForwardReq();
		group.add(
			rxNostr
				.use(liveReq, relayScope)
				.pipe(uniqueLiveEvents)
				.subscribe(({ event }) => handleTimelineEvent(event, 'live'))
		);
		liveReq.emit(
			nextFilters.map((filter) => {
				const liveFilter = { ...filter };
				delete liveFilter.until;
				liveFilter.since = subscriptionBoundary;
				return liveFilter as LazyFilter;
			})
		);
		restartInitialRequest();
		return group;
	}

	function restartInitialRequest() {
		setLoading(true);
		initialRequest?.unsubscribe();
		const work = new Subscription();
		initialRequest = work;
		subscriptions.add(work);
		refreshHistory();
		const filters = getBackwardFilters(subscriptionBoundary, timelineInitialLimit);
		if (filters.length === 0 || relayUrls.length === 0) {
			work.unsubscribe();
			if (pendingSources === 0) {
				setLoading(false);
			}
			refreshHistory();
			return;
		}
		const clearPreview = () => onInitialPreview?.([]);
		work.add(clearPreview);
		collectBackward(
			work,
			filters,
			timelineInitialLimit,
			false,
			(events, _received, failed) => {
				historyUntil = events.at(-1)?.created_at ?? subscriptionBoundary;
				for (const event of events) {
					if (!historicalIds.has(event.id) && !liveIds.has(event.id)) {
						historicalIds.add(event.id);
						handleTimelineEvent(event, 'initial');
					}
				}
				onError(
					failed && historicalIds.size === 0 && liveIds.size === 0
						? `${relayUrls.join(', ')}: Relay error`
						: null
				);
				work.remove(clearPreview);
				onInitialPreview?.([], true);
				work.unsubscribe();
				if (pendingSources === 0) {
					setLoading(false);
				}
				refreshHistory();
			},
			onInitialPreview &&
				((events) => {
					onInitialPreview(events);
					for (const event of events) {
						requestTimelineEventDetails(event);
					}
				})
		);
	}

	function refreshHistory() {
		if (!subscriptions.closed && !historyRequest) {
			onHistoryChange?.(
				pendingSources === 0 &&
					initialRequest?.closed &&
					relayUrls.length > 0 &&
					getBackwardFilters(historyUntil, 1).length > 0
					? 'ready'
					: 'unavailable'
			);
		}
	}

	function loadOlder(
		pageSize: number,
		storePage: (events: Nostr.Event[], signal: AbortSignal) => Promise<void>
	) {
		if (
			subscriptions.closed ||
			historyRequest ||
			!initialRequest?.closed ||
			pendingSources > 0 ||
			relayUrls.length === 0
		) {
			return;
		}
		const historyFilters = getBackwardFilters(historyUntil, pageSize);
		if (historyFilters.length === 0) {
			return;
		}

		const abort = new AbortController();
		const work = new Subscription(() => abort.abort());
		historyRequest = work;
		subscriptions.add(work);
		onHistoryChange?.('loading');

		function finish(failed: boolean) {
			work.unsubscribe();
			historyRequest = undefined;
			if (failed) {
				onHistoryChange?.('failed');
			} else {
				refreshHistory();
			}
		}

		collectBackward(work, historyFilters, pageSize, true, async (events, received, failed) => {
			try {
				if (events.length > 0) {
					await storePage(events, abort.signal);
				}
			} catch {
				if (!work.closed) {
					finish(true);
				}
				return;
			}
			if (work.closed) {
				return;
			}
			const oldest = events.at(-1);
			if (oldest) {
				historyUntil = oldest.created_at;
			} else if (!failed) {
				historyUntil = received
					? Math.max(...historyFilters.map(({ until }) => Number(until))) - 1
					: -1;
			}
			for (const event of events) {
				historicalIds.add(event.id);
				requestTimelineEventDetails(event);
			}
			if (!failed) {
				onError(null);
			}
			finish(failed);
		});
	}

	function getAddressFilter(address: AuthorAddress): NostrFilter {
		const filter: NostrFilter = {
			kinds: [address.kind],
			authors: [address.pubkey],
			limit: 1
		};

		if (isAddressableKind(address.kind)) {
			filter['#d'] = [address.identifier];
		}

		return filter;
	}

	function resolveAddress(address: AuthorAddress, sourceFilters: NostrFilter[]) {
		const key: LatestEventKey = [address.pubkey, address.kind, address.identifier];
		const addressReq = createRxBackwardReq();
		const addressRelayUrls = address.kind === Contacts ? profileRelayUrls : relayUrls;
		const resolution = new Subscription(trackSourceResolution());
		let appliedEvent: Nostr.Event | undefined;
		let appliedAuthors: string[] = [];
		let activeGroup: Subscription | undefined;

		function applyEvent(event: Nostr.Event) {
			if (subscriptions.closed || !shouldReplaceCurrentEvent(event, appliedEvent)) {
				return;
			}

			appliedEvent = event;
			const authors = [
				...event.tags.flatMap((tag) => (tag[0] === 'p' && tag[1] ? [tag[1]] : [])),
				...(address.kind === Contacts ? [address.pubkey] : [])
			];
			const expandedFilters = sourceFilters.flatMap((filter) => {
				const expanded = expandAddressAuthors(filter, authors);
				return expanded ? [expanded] : [];
			});
			const nextAuthors = expandedFilters[0]?.authors ?? [];
			const previousAuthors = new Set(appliedAuthors);
			if (
				nextAuthors.length === previousAuthors.size &&
				nextAuthors.every((author) => previousAuthors.has(author))
			) {
				return;
			}

			appliedAuthors = nextAuthors;
			historyRequest?.unsubscribe();
			historyRequest = undefined;
			historyUntil = subscriptionBoundary;
			activeGroup?.unsubscribe();
			activeGroup = startTimelineFilters(expandedFilters);
		}

		const cachedEvents = from(liveQuery(() => getCachedLatestEvent(key).catch(() => null)));
		const relayResult = rxNostr.use(addressReq).pipe(
			takeUntil(timer(backwardRequestTimeoutMs)),
			filter(({ event }) => matchesLatestEventKey(event, key)),
			catchError(() => EMPTY),
			reduce(
				(latest: Nostr.Event | undefined, { event }) =>
					shouldReplaceCurrentEvent(event, latest) ? event : latest,
				undefined
			),
			switchMap(async (event) => ({
				event,
				stored: event && (await putCachedLatestEvent(event).catch(() => undefined))
			})),
			startWith(undefined)
		);

		subscriptions.add(
			combineLatest([cachedEvents, relayResult]).subscribe(([cached, network]) => {
				if (cached) {
					applyEvent(cached);
				}
				// Observe successful writes through the cache, which may already hold a newer event.
				if (network?.event && (cached === null || !network.stored)) {
					applyEvent(network.event);
				}
				if (appliedEvent || (network && !network.event)) {
					resolution.unsubscribe();
				}
			})
		);

		addressReq.emit(getAddressFilter(address) as LazyFilter, { relays: addressRelayUrls });
		addressReq.over();
	}

	function requestReferencedEvents(referenceEvent: Nostr.Event, tags: string[][]) {
		if (tags.length === 0) {
			return;
		}
		const embeddedEvent =
			referenceEvent.kind === Repost ? getVerifiedEmbeddedRepostedEvent(referenceEvent) : null;
		if (embeddedEvent) {
			onReferencedEvent(referenceEvent.id, embeddedEvent);
			requestProfiles([embeddedEvent.pubkey], profileRelayUrls);
			return;
		}

		const ids = [...new Set(tags.map((tag) => tag[1]))];
		const hints = getAdditionalReferenceTags
			? tags.flatMap((tag) => normalizeRelay(tag[2]) ?? [])
			: [];

		const referenceReq = createRxBackwardReq();
		let remaining = ids.length;
		const subscription = rxNostr
			.use(referenceReq)
			.pipe(
				filter(({ event }) => ids.includes(event.id)),
				uniq(),
				take(ids.length)
			)
			.subscribe({
				next: ({ event }) => {
					remaining -= 1;
					onReferencedEvent(referenceEvent.id, event);
					requestProfiles([event.pubkey], profileRelayUrls);
				},
				complete: () => {
					if (remaining > 0) {
						onReferencedEventUnavailable(referenceEvent.id);
					}
				}
			});

		subscriptions.add(subscription);
		referenceReq.emit({ ids } as LazyFilter, { relays: combineRelays(relayUrls, hints) });
		referenceReq.over();
	}

	const directFilters: NostrFilter[] = [];
	const sources = new Map<string, { address: AuthorAddress; filters: NostrFilter[] }>();
	for (const filter of filters) {
		const address = getFilterAuthorAddress(filter);
		if (!address) {
			directFilters.push(filter);
			continue;
		}

		const source = sources.get(address.key);
		if (source) {
			source.filters.push(filter);
		} else {
			sources.set(address.key, { address, filters: [filter] });
		}
	}

	const finishSetup = trackSourceResolution();
	startTimelineFilters(directFilters);
	for (const { address, filters } of sources.values()) {
		resolveAddress(address, filters);
	}
	finishSetup();

	function requestTimelineEventDetails(event: Nostr.Event) {
		if (requestedDetails.has(event.id)) {
			return;
		}
		requestedDetails.add(event.id);
		requestProfiles([event.pubkey], profileRelayUrls);
		const primaryTag =
			event.kind === Repost || event.kind === Reaction ? getLastEventTag(event) : undefined;
		requestReferencedEvents(event, [
			...(primaryTag ? [primaryTag] : []),
			...(getAdditionalReferenceTags?.(event) ?? [])
		]);
	}

	function handleTimelineEvent(event: Nostr.Event, phase: TimelineEventPhase) {
		if (phase === 'live' && liveIds.size === 1 && historicalIds.size === 0) {
			onError(null);
		}
		onEvent(event, { phase });
		requestTimelineEventDetails(event);
	}

	return {
		loadOlder,
		stop() {
			subscriptions.unsubscribe();
		}
	};
}

function matchesLatestEventKey(event: Nostr.Event, [pubkey, kind, identifier]: LatestEventKey) {
	try {
		const [eventPubkey, eventKind, eventIdentifier] = getLatestEventKey(event);
		return eventPubkey === pubkey && eventKind === kind && eventIdentifier === identifier;
	} catch {
		return false;
	}
}
