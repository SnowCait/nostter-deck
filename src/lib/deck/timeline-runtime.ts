import { getLastEventTag } from '$lib/nostr/posts';
import { ChannelMessage, Reaction, Repost, ShortTextNote } from 'nostr-tools/kinds';
import type * as Nostr from 'nostr-typedef';
import type { Column, ColumnConfig, TimelineColumnConfig } from './types';
import type { NostrFilter } from '$lib/nostr/filters';
import type { RelaySelection } from '$lib/nostr/relays';
import {
	eventToPost,
	reactionEventToPost,
	repostEventToPost
} from '$lib/features/posts/post-model';
import { searchRelays } from '$lib/nostr/relays';
import type { TimelineCursor } from './timeline-cache';
import type { TimelineHistoryStatus } from '$lib/nostr/timeline';
import type { Profile } from '$lib/nostr/profiles';

export type TimelineRuntime = {
	timelineKey: string;
	getAdditionalReferenceTags?: (event: Nostr.Event) => string[][];
	visibleEventIds: string[];
	livePrefixLength: number;
	initialPreview?: Nostr.Event[];
	loadedEventsById: Record<string, Nostr.Event>;
	unavailableReferenceEventIds: string[];
	olderPage?: TimelineCursor | 'latest';
	newerPage?: TimelineCursor;
	isLoadingOlder: boolean;
	historyStatus: TimelineHistoryStatus;
	isLoadingNewer: boolean;
	isLoading: boolean;
	error: string | null;
};

export type TimelineRequest = {
	filters: NostrFilter[];
	relays: RelaySelection;
	relayDirection?: 'write';
};

export const timelinePageSize = 100;
export const maxVisibleTimelineEvents = 200;

export function emptyTimelineRuntime(timelineKey = ''): TimelineRuntime {
	return {
		timelineKey,
		visibleEventIds: [],
		livePrefixLength: 0,
		loadedEventsById: {},
		unavailableReferenceEventIds: [],
		isLoadingOlder: false,
		historyStatus: 'unavailable',
		isLoadingNewer: false,
		isLoading: false,
		error: null
	};
}

export type FetchableTimelineColumn = TimelineColumnConfig;

export function isFetchableTimelineColumn(column: ColumnConfig): column is FetchableTimelineColumn {
	return column.type === 'timeline';
}

export function getTimelineRequest(column: ColumnConfig): TimelineRequest | null {
	if (!isFetchableTimelineColumn(column)) {
		return null;
	}

	if (column.timelineKind === 'custom') {
		return {
			filters: column.filters,
			relays: column.relays
		};
	}

	if (column.sourceKey === 'timeline_following') {
		return {
			filters: [
				{
					kinds: [ShortTextNote],
					authors: `3:${column.pubkey}:`
				}
			],
			relays: column.relays
		};
	}

	if (column.sourceKey === 'timeline_user_posts') {
		return {
			filters: [
				{
					kinds: [ShortTextNote, Repost],
					authors: [column.pubkey]
				}
			],
			relays: column.relays,
			relayDirection: 'write'
		};
	}

	if (column.sourceKey === 'nav_notifications') {
		return {
			filters: [
				{
					kinds: [ShortTextNote, Repost, Reaction],
					'#p': [column.pubkey]
				}
			],
			relays: column.relays
		};
	}

	if (column.sourceKey === 'timeline_channel') {
		return {
			filters: [
				{
					kinds: [ChannelMessage],
					'#e': [column.channelId]
				}
			],
			relays: column.relays
		};
	}

	return {
		filters: [{ kinds: [ShortTextNote], search: column.query }],
		relays: { type: 'custom', urls: [...searchRelays] }
	};
}

export function getTimelineSignature(request: TimelineRequest) {
	return hashString(stableStringify(request));
}

export function compareEventsByNip01(left: Nostr.Event, right: Nostr.Event) {
	if (left.created_at !== right.created_at) {
		return right.created_at - left.created_at;
	}

	return left.id.localeCompare(right.id);
}

export function orderTimelineEventIds(
	liveIds: string[],
	historicalIds: string[],
	eventsById: Record<string, Nostr.Event>,
	limit = maxVisibleTimelineEvents
) {
	const live = new Set(liveIds);
	const historical = [...new Set(historicalIds)]
		.filter((id) => !live.has(id))
		.sort((left, right) => compareEventsByNip01(eventsById[left], eventsById[right]));
	return {
		visibleEventIds: [...live, ...historical].slice(0, limit),
		livePrefixLength: Math.min(live.size, limit)
	};
}

export function getReferencedEventId(event: Nostr.Event) {
	if (event.kind !== Repost && event.kind !== Reaction) {
		return null;
	}

	return getLastEventTag(event)?.[1] ?? null;
}

export function withInitialPreview(runtime: TimelineRuntime, limit = maxVisibleTimelineEvents) {
	if (!runtime.initialPreview?.length || runtime.newerPage) {
		return runtime;
	}
	const eventsById = {
		...Object.fromEntries(runtime.initialPreview.map((event) => [event.id, event])),
		...runtime.loadedEventsById
	};
	return {
		...runtime,
		loadedEventsById: eventsById,
		...orderTimelineEventIds(
			runtime.visibleEventIds.slice(0, runtime.livePrefixLength),
			[
				...runtime.visibleEventIds.slice(runtime.livePrefixLength),
				...runtime.initialPreview.map((event) => event.id)
			],
			eventsById,
			limit
		)
	};
}

export function timelineRuntimeToPosts(
	runtime: TimelineRuntime,
	getProfile: (pubkey: string) => Profile | undefined,
	isMuted: (pubkey: string) => boolean = () => false
) {
	return runtime.visibleEventIds.flatMap((eventId) => {
		const event = runtime.loadedEventsById[eventId];
		if (!event) {
			return [];
		}

		const referencedEventId = getReferencedEventId(event);
		const referencedEvent = runtime.loadedEventsById[referencedEventId ?? ''];
		const post =
			event.kind === Repost
				? repostEventToPost(event, referencedEvent, getProfile)
				: event.kind === Reaction
					? reactionEventToPost(event, referencedEvent, getProfile)
					: eventToPost(event, getProfile(event.pubkey));
		if (post.referenceType) {
			post.referenceStatus = referencedEvent
				? 'loaded'
				: runtime.unavailableReferenceEventIds.includes(event.id)
					? 'unavailable'
					: 'loading';
		}
		if (!post.referenceType && post.mutePubkeys.some(isMuted)) {
			return [];
		}

		return [post];
	});
}

export function toRuntimeColumn(
	column: ColumnConfig,
	runtime: TimelineRuntime,
	getProfile: (pubkey: string) => Profile | undefined,
	isMuted: (pubkey: string) => boolean = () => false
): Column {
	if (!isFetchableTimelineColumn(column)) {
		return { ...column };
	}

	return {
		...column,
		posts: timelineRuntimeToPosts(runtime, getProfile, isMuted),
		hasOlderStored: runtime.olderPage !== undefined,
		hasNewerStored: runtime.newerPage !== undefined,
		isLoadingOlder: runtime.isLoadingOlder,
		isLoadingNewer: runtime.isLoadingNewer,
		isLoading: runtime.isLoading,
		error: runtime.error
	};
}

function stableStringify(value: unknown): string {
	if (value === null || typeof value !== 'object') {
		return JSON.stringify(value);
	}
	if (Array.isArray(value)) {
		return `[${value.map((item) => stableStringify(item)).join(',')}]`;
	}

	const entries = Object.entries(value).sort(([left], [right]) => left.localeCompare(right));
	return `{${entries
		.map(([key, entryValue]) => `${JSON.stringify(key)}:${stableStringify(entryValue)}`)
		.join(',')}}`;
}

function hashString(value: string) {
	let hash = 0x811c9dc5;
	for (const character of value) {
		hash ^= character.charCodeAt(0);
		hash = Math.imul(hash, 0x01000193);
	}

	return (hash >>> 0).toString(16).padStart(8, '0');
}
