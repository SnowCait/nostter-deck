import { describe, expect, test } from 'vitest';
import { ChannelMessage, Reaction, Repost, ShortTextNote } from 'nostr-tools/kinds';
import type * as Nostr from 'nostr-typedef';
import {
	emptyTimelineRuntime,
	getReferencedEventId,
	getTimelineRequest,
	timelineRuntimeToPosts,
	withInitialPreview
} from './timeline-runtime';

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

describe('timeline runtime', () => {
	test('replaces preview posts while preserving live and previously confirmed posts', () => {
		const live = event('1', 30);
		const confirmed = event('2', 10);
		const evicted = event('3', 20);
		const newer = event('4', 25);
		const runtime = {
			...emptyTimelineRuntime(),
			livePrefixLength: 1,
			visibleEventIds: [live.id, confirmed.id],
			loadedEventsById: { [live.id]: live, [confirmed.id]: confirmed }
		};
		const preview = (events: Nostr.Event[]) =>
			withInitialPreview({ ...runtime, initialPreview: events }).visibleEventIds;

		expect(preview([live, evicted])).toEqual([live.id, evicted.id, confirmed.id]);
		expect(preview([live, newer])).toEqual([live.id, newer.id, confirmed.id]);
		expect(preview([])).toEqual([live.id, confirmed.id]);
	});

	test('uses the last e tag as a reaction reference', () => {
		const reaction = event('7'.repeat(64), 100, {
			kind: Reaction,
			tags: [
				['e', 'first-reference'],
				['p', 'a'.repeat(64)],
				['e', 'last-reference']
			]
		});

		expect(getReferencedEventId(reaction)).toBe('last-reference');
	});

	test('uses the last e tag as a repost reference', () => {
		const repost = event('6'.repeat(64), 100, {
			kind: Repost,
			tags: [
				['e', 'first-reference'],
				['e', 'last-reference']
			]
		});

		expect(getReferencedEventId(repost)).toBe('last-reference');
	});

	test('does not return references for non-repost and non-reaction events', () => {
		const note = event('1'.repeat(64), 100, {
			kind: ShortTextNote,
			tags: [['e', 'referenced-event']]
		});

		expect(getReferencedEventId(note)).toBeNull();
	});

	test('converts channel messages to posts', () => {
		const channelMessage = event('4'.repeat(64), 100, {
			kind: ChannelMessage
		});
		const runtime = {
			...emptyTimelineRuntime(),
			visibleEventIds: [channelMessage.id],
			loadedEventsById: {
				[channelMessage.id]: channelMessage
			}
		};

		expect(timelineRuntimeToPosts(runtime, () => undefined)).toMatchObject([
			{
				id: channelMessage.id,
				body: channelMessage.content
			}
		]);
	});

	test('hides direct posts from muted authors but keeps reference placeholders', () => {
		const mutedPubkey = 'a'.repeat(64);
		const direct = event('4'.repeat(64), 200);
		const repost = event('5'.repeat(64), 100, {
			kind: Repost,
			tags: [
				['e', direct.id],
				['p', mutedPubkey]
			]
		});
		const runtime = {
			...emptyTimelineRuntime(),
			visibleEventIds: [direct.id, repost.id],
			loadedEventsById: {
				[direct.id]: direct,
				[repost.id]: repost
			}
		};

		expect(
			timelineRuntimeToPosts(
				runtime,
				() => undefined,
				(pubkey) => pubkey === mutedPubkey
			)
		).toMatchObject([
			{
				id: repost.id,
				referenceType: 'repost',
				mutePubkeys: [mutedPubkey]
			}
		]);
	});

	test('tracks unresolved and unavailable reference display states without changing order', () => {
		const referencedEventId = '9'.repeat(64);
		const repost = event('5'.repeat(64), 200, {
			kind: Repost,
			tags: [['e', referencedEventId]]
		});
		const direct = event('6'.repeat(64), 100, { kind: ChannelMessage });
		const runtime = {
			...emptyTimelineRuntime(),
			visibleEventIds: [repost.id, direct.id],
			loadedEventsById: {
				[repost.id]: repost,
				[direct.id]: direct
			}
		};

		expect(timelineRuntimeToPosts(runtime, () => undefined)).toMatchObject([
			{ id: repost.id, referenceStatus: 'loading' },
			{ id: direct.id }
		]);
		expect(
			timelineRuntimeToPosts(
				{ ...runtime, unavailableReferenceEventIds: [repost.id] },
				() => undefined
			)
		).toMatchObject([{ id: repost.id, referenceStatus: 'unavailable' }, { id: direct.id }]);
	});

	test('creates a channel timeline request', () => {
		expect(
			getTimelineRequest({
				id: 'channel',
				type: 'timeline',
				timelineKind: 'preset',
				sourceKey: 'timeline_channel',
				channelId: '4'.repeat(64),
				relays: { type: 'custom', urls: ['wss://relay.example/'] },
				width: 'standard'
			})
		).toEqual({
			filters: [{ kinds: [ChannelMessage], '#e': ['4'.repeat(64)] }],
			relays: {
				type: 'custom',
				urls: expect.arrayContaining(['wss://relay.example/'])
			}
		});
	});

	test('creates a Following Timeline request', () => {
		expect(
			getTimelineRequest({
				id: 'following',
				type: 'timeline',
				timelineKind: 'preset',
				sourceKey: 'timeline_following',
				pubkey: '5'.repeat(64),
				relays: { type: 'custom', urls: ['wss://relay.example/'] },
				width: 'standard'
			})
		).toEqual({
			filters: [
				{
					kinds: [ShortTextNote],
					authors: `3:${'5'.repeat(64)}:`
				}
			],
			relays: {
				type: 'custom',
				urls: expect.arrayContaining(['wss://relay.example/'])
			}
		});
	});
});
