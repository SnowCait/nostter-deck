import { describe, expect, test } from 'vitest';
import { createColumnConfigFromDraft, type AddColumnDraft } from './add-column';

const baseDraft = { id: 'column-1' };

describe('column config drafts', () => {
	test('creates a website column config', () => {
		expect(
			createColumnConfigFromDraft({
				...baseDraft,
				columnType: 'website',
				websiteUrl: 'https://example.com/'
			})
		).toEqual({
			id: 'column-1',
			type: 'website',
			url: 'https://example.com/',
			width: 'standard'
		});
	});

	test('creates a Following Timeline column config', () => {
		expect(
			createColumnConfigFromDraft({
				...baseDraft,
				columnType: 'timeline_following',
				followingTargetPubkey: 'a'.repeat(64),
				presetTimelineRelays: null
			})
		).toEqual({
			id: 'column-1',
			type: 'timeline',
			timelineKind: 'preset',
			sourceKey: 'timeline_following',
			pubkey: 'a'.repeat(64),
			relays: { type: 'nip65', pubkey: 'a'.repeat(64) },
			width: 'standard'
		});
	});

	test('creates a search column config with a trimmed query', () => {
		expect(
			createColumnConfigFromDraft({
				...baseDraft,
				columnType: 'timeline_search',
				searchQuery: ' nostter '
			})
		).toEqual({
			id: 'column-1',
			type: 'timeline',
			timelineKind: 'preset',
			sourceKey: 'timeline_search',
			query: 'nostter',
			width: 'standard'
		});
	});

	test('creates a channel column config', () => {
		expect(
			createColumnConfigFromDraft({
				...baseDraft,
				columnType: 'timeline_channel',
				channelTarget: { channelId: 'b'.repeat(64), relays: ['wss://relay.example/'] },
				presetTimelineRelays: null
			})
		).toEqual({
			id: 'column-1',
			type: 'timeline',
			timelineKind: 'preset',
			sourceKey: 'timeline_channel',
			channelId: 'b'.repeat(64),
			relays: {
				type: 'custom',
				urls: expect.arrayContaining(['wss://relay.example/'])
			},
			width: 'standard'
		});
	});

	test('uses explicit relays for a Following Timeline column', () => {
		expect(
			createColumnConfigFromDraft({
				...baseDraft,
				columnType: 'timeline_following',
				followingTargetPubkey: 'a'.repeat(64),
				presetTimelineRelays: { type: 'default' }
			})
		).toMatchObject({
			sourceKey: 'timeline_following',
			relays: { type: 'default' }
		});
	});

	test('creates a custom timeline column config', () => {
		expect(
			createColumnConfigFromDraft({
				...baseDraft,
				columnType: 'custom_timeline',
				customTimelineFilters: [{ kinds: [1], limit: 20 }],
				customTimelineRelays: { type: 'nip65', pubkey: 'a'.repeat(64) }
			})
		).toEqual({
			id: 'column-1',
			type: 'timeline',
			timelineKind: 'custom',
			filters: [{ kinds: [1], limit: 20 }],
			relays: { type: 'nip65', pubkey: 'a'.repeat(64) },
			width: 'standard'
		});
	});

	test.each([
		{ ...baseDraft, columnType: 'website', websiteUrl: null },
		{
			...baseDraft,
			columnType: 'timeline_following',
			followingTargetPubkey: null,
			presetTimelineRelays: null
		},
		{ ...baseDraft, columnType: 'timeline_search', searchQuery: '   ' },
		{
			...baseDraft,
			columnType: 'timeline_channel',
			channelTarget: null,
			presetTimelineRelays: null
		},
		{
			...baseDraft,
			columnType: 'custom_timeline',
			customTimelineFilters: null,
			customTimelineRelays: null
		}
	] satisfies AddColumnDraft[])(
		'returns null when required draft data is missing for $columnType',
		(draft) => {
			expect(createColumnConfigFromDraft(draft)).toBeNull();
		}
	);
});
