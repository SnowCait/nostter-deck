import type { UserPostsSettings } from '$lib/features/user-posts/domain/user-posts-actions';
import type { ColumnConfig, ColumnSourceKey } from './types';
import type { NostrFilter } from '$lib/nostr/filters';
import type { RelaySelection } from '$lib/nostr/relays';
import type { ChannelPointer } from '$lib/nostr/nip19';
import { combineRelays, defaultRelays } from '$lib/nostr/relays';

export type AddColumnType = ColumnSourceKey | 'custom_timeline' | 'website';

export type AddColumnDraft = {
	id: string;
} & (
	| { columnType: 'website'; websiteUrl: string | null }
	| { columnType: 'timeline_search'; searchQuery: string }
	| { columnType: 'timeline_user_posts'; userPostsSettings: UserPostsSettings | null }
	| {
			columnType: 'timeline_following';
			followingTargetPubkey: string | null;
			presetTimelineRelays: RelaySelection | null;
	  }
	| {
			columnType: 'nav_notifications';
			notificationsTarget: string | null;
			presetTimelineRelays: RelaySelection | null;
	  }
	| {
			columnType: 'timeline_channel';
			channelTarget: ChannelPointer | null;
			presetTimelineRelays: RelaySelection | null;
	  }
	| {
			columnType: 'custom_timeline';
			customTimelineFilters: NostrFilter[] | null;
			customTimelineRelays: RelaySelection | null;
	  }
);

function getPointerRelaySelection(relays: string[]): RelaySelection {
	return relays.length > 0
		? { type: 'custom', urls: combineRelays([...defaultRelays], relays) }
		: { type: 'default' };
}

export function createColumnConfigFromDraft(draft: AddColumnDraft): ColumnConfig | null {
	if (draft.columnType === 'website') {
		return draft.websiteUrl
			? {
					id: draft.id,
					type: 'website',
					url: draft.websiteUrl,
					width: 'standard'
				}
			: null;
	}

	if (draft.columnType === 'custom_timeline') {
		return draft.customTimelineFilters && draft.customTimelineRelays
			? {
					id: draft.id,
					type: 'timeline',
					timelineKind: 'custom',
					filters: draft.customTimelineFilters,
					relays: draft.customTimelineRelays,
					width: 'standard'
				}
			: null;
	}

	if (draft.columnType === 'timeline_following') {
		return draft.followingTargetPubkey
			? {
					id: draft.id,
					type: 'timeline',
					timelineKind: 'preset',
					sourceKey: draft.columnType,
					pubkey: draft.followingTargetPubkey,
					relays: draft.presetTimelineRelays ?? {
						type: 'nip65',
						pubkey: draft.followingTargetPubkey
					},
					width: 'standard'
				}
			: null;
	}

	if (draft.columnType === 'timeline_user_posts') {
		return draft.userPostsSettings
			? {
					...draft.userPostsSettings,
					id: draft.id,
					type: 'timeline',
					timelineKind: 'preset',
					sourceKey: draft.columnType,
					width: 'standard'
				}
			: null;
	}

	if (draft.columnType === 'nav_notifications') {
		return draft.notificationsTarget && draft.presetTimelineRelays
			? {
					id: draft.id,
					type: 'timeline',
					timelineKind: 'preset',
					sourceKey: draft.columnType,
					pubkey: draft.notificationsTarget,
					relays: draft.presetTimelineRelays,
					includeOwnEvents: false,
					width: 'standard'
				}
			: null;
	}

	if (draft.columnType === 'timeline_search') {
		const query = draft.searchQuery.trim();
		return query
			? {
					id: draft.id,
					type: 'timeline',
					timelineKind: 'preset',
					sourceKey: draft.columnType,
					query,
					width: 'standard'
				}
			: null;
	}

	return draft.channelTarget
		? {
				id: draft.id,
				type: 'timeline',
				timelineKind: 'preset',
				sourceKey: draft.columnType,
				channelId: draft.channelTarget.channelId,
				relays: draft.presetTimelineRelays ?? getPointerRelaySelection(draft.channelTarget.relays),
				width: 'standard'
			}
		: null;
}
