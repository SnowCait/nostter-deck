import { expect, test } from '@playwright/test';
import { Contacts, ShortTextNote } from 'nostr-tools/kinds';
import { npubEncode } from 'nostr-tools/nip19';
import type * as Nostr from 'nostr-typedef';
import {
	addCustomTimelineColumn,
	addPresetColumn,
	deckColumns,
	openDeck
} from './helpers/deck-page';

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		window.__NOSTTER_DECK_SKIP_NOSTR_VERIFY__ = true;
	});
	await page.route(/^https:\/\//, async (route) => {
		if (route.request().headers().accept === 'application/nostr+json') {
			await route.fulfill({ json: {} });
		} else {
			await route.fallback();
		}
	});
});

test('a Following Timeline displays cached authors before refresh and keeps their posts afterward', async ({
	page
}) => {
	const owner = 'a'.repeat(64);
	const oldAuthor = 'b'.repeat(64);
	const newAuthor = 'c'.repeat(64);
	const postRelay = 'wss://timeline.example/';
	const createdAt = Math.floor(Date.now() / 1000) - 60;
	const oldList = {
		id: '1'.repeat(64),
		kind: Contacts,
		pubkey: owner,
		created_at: createdAt - 10,
		tags: [['p', oldAuthor]],
		content: '',
		sig: '0'.repeat(128)
	};
	const newList = {
		...oldList,
		id: '2'.repeat(64),
		created_at: createdAt - 5,
		tags: [['p', newAuthor]]
	};
	const posts = [
		{
			id: '3'.repeat(64),
			kind: ShortTextNote,
			pubkey: oldAuthor,
			created_at: createdAt,
			tags: [],
			content: 'Post from the cached follow list',
			sig: '0'.repeat(128)
		},
		{
			id: '4'.repeat(64),
			kind: ShortTextNote,
			pubkey: newAuthor,
			created_at: createdAt + 1,
			tags: [],
			content: 'Post from the refreshed follow list',
			sig: '0'.repeat(128)
		}
	];
	const { promise: waitForRefresh, resolve: releaseRefresh } = Promise.withResolvers<void>();
	let refreshPending = false;
	let refreshRequested = false;

	await page.routeWebSocket(/.*/, (socket) => {
		socket.onMessage(async (message) => {
			const [command, subscriptionId, ...filters] = JSON.parse(String(message)) as [
				string,
				string,
				...Nostr.Filter[]
			];
			if (command !== 'REQ') {
				return;
			}
			if (
				filters.some(({ kinds, authors }) => kinds?.includes(Contacts) && authors?.includes(owner))
			) {
				if (refreshPending) {
					refreshRequested = true;
					await waitForRefresh;
				}
				socket.send(JSON.stringify(['EVENT', subscriptionId, refreshPending ? newList : oldList]));
			}
			if (socket.url() === postRelay) {
				for (const post of posts) {
					if (
						filters.some(
							({ kinds, authors, until }) =>
								kinds?.includes(ShortTextNote) &&
								authors?.includes(post.pubkey) &&
								until !== undefined &&
								post.created_at <= until
						)
					) {
						socket.send(JSON.stringify(['EVENT', subscriptionId, post]));
					}
				}
			}
			socket.send(JSON.stringify(['EOSE', subscriptionId]));
		});
	});

	await openDeck(page);
	await addPresetColumn(page, 'timeline_following', {
		followingTarget: npubEncode(owner),
		customRelays: postRelay
	});
	const column = deckColumns(page).first();
	const oldPost = column.getByText(posts[0].content, { exact: true });
	const newPost = column.getByText(posts[1].content, { exact: true });
	await expect(oldPost).toBeVisible();

	refreshPending = true;
	await page.reload();
	await expect.poll(() => refreshRequested).toBe(true);
	await expect(oldPost).toBeVisible();
	await expect(newPost).toHaveCount(0);

	releaseRefresh();
	await expect(newPost).toBeVisible();
	await expect(oldPost).toBeVisible();
});

test('follow and unfollow update an open Following Timeline and retain its posts', async ({
	page
}) => {
	const owner = 'a'.repeat(64);
	const author = 'b'.repeat(64);
	const timelineRelay = 'wss://following.example/';
	const post: Nostr.Event = {
		id: '1'.repeat(64),
		kind: ShortTextNote,
		pubkey: author,
		created_at: Math.floor(Date.now() / 1000) - 60,
		tags: [],
		content: 'Post from the newly followed author',
		sig: '0'.repeat(128)
	};
	const initialList: Nostr.Event = {
		...post,
		id: '2'.repeat(64),
		kind: Contacts,
		pubkey: owner,
		content: ''
	};
	let followingAuthors: string[] | undefined;

	await page.routeWebSocket(/.*/, (socket) => {
		socket.onMessage((message) => {
			const packet = JSON.parse(String(message)) as
				['EVENT', Nostr.Event] | ['REQ', string, ...Nostr.Filter[]] | ['CLOSE', string];
			if (packet[0] === 'EVENT') {
				socket.send(JSON.stringify(['OK', packet[1].id, true, '']));
			} else if (packet[0] === 'REQ') {
				const [, subscriptionId, ...filters] = packet;
				for (const { kinds, authors, since } of filters) {
					if (kinds?.includes(Contacts) && authors?.includes(owner)) {
						socket.send(JSON.stringify(['EVENT', subscriptionId, initialList]));
					}
					if (kinds?.includes(ShortTextNote)) {
						if (socket.url() === timelineRelay && since !== undefined) {
							followingAuthors = authors;
						}
						if (since === undefined && authors?.includes(author)) {
							socket.send(JSON.stringify(['EVENT', subscriptionId, post]));
						}
					}
				}
				socket.send(JSON.stringify(['EOSE', subscriptionId]));
			}
		});
	});

	await openDeck(page, { isLoggedIn: true });
	await addCustomTimelineColumn(page, {
		filters: [{ kinds: [ShortTextNote], authors: [author] }]
	});
	await addPresetColumn(page, 'timeline_following', {
		followingTarget: npubEncode(owner),
		customRelays: timelineRelay
	});
	const [source, following] = await deckColumns(page).all();
	const followingPost = following.getByText(post.content, { exact: true });
	await expect.poll(() => followingAuthors).toEqual([owner]);
	await expect(followingPost).toHaveCount(0);

	await source
		.getByRole('button', { name: /Open .* profile/ })
		.first()
		.click();
	const profile = page.getByTestId('profile-column');
	await profile.getByRole('button', { name: 'Follow', exact: true }).click();
	await expect(followingPost).toBeVisible();
	await expect.poll(() => followingAuthors).toContain(author);

	await profile.getByRole('button', { name: 'Following', exact: true }).click();
	await expect.poll(() => followingAuthors).toEqual([owner]);
	await expect(followingPost).toBeVisible();
});
