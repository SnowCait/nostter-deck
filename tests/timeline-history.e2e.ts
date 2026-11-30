import { expect, test } from '@playwright/test';
import { ShortTextNote } from 'nostr-tools/kinds';
import type * as Nostr from 'nostr-typedef';
import { defaultRelays } from '$lib/nostr/relays';
import { deckColumns, openDeck, selectColumnType } from './helpers/deck-page';

test('loads older posts on demand, retries a failed request, and keeps receiving live posts', async ({
	page
}) => {
	const relay = 'wss://timeline-history.example/';
	const failingRelay = 'wss://timeline-history-failing.example/';
	const pubkey = 'a'.repeat(64);
	const boundary = Math.floor(Date.now() / 1000) - 60;
	function post(id: string, content: string, created_at: number): Nostr.Event {
		return {
			id: id.repeat(64),
			kind: ShortTextNote,
			pubkey,
			created_at,
			content,
			tags: [],
			sig: '0'.repeat(128)
		};
	}
	const initial = post('2', 'Initial post', boundary);
	const sameSecond = post('1', 'Another post in the same second', boundary);
	const older = post('3', 'Older post', boundary - 1);
	const live = post('4', 'Live post', boundary + 120);
	const filters = {
		kinds: [ShortTextNote],
		authors: [pubkey],
		since: boundary - 10,
		until: boundary + 180
	};
	const historyFilters: Nostr.Filter[] = [];
	const liveRequests: string[] = [];
	let sendLive = () => {};
	const { promise: waitForFirstResponse, resolve: finishFirstRequest } =
		Promise.withResolvers<void>();

	const { promise: waitForInitialEose, resolve: finishInitial } = Promise.withResolvers<void>();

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
	await page.routeWebSocket(/.*/, (socket) => {
		socket.onMessage(async (message) => {
			const [command, id, filter] = JSON.parse(String(message)) as [string, string, Nostr.Filter];
			if (command !== 'REQ') {
				return;
			}
			const send = (event: Nostr.Event) => socket.send(JSON.stringify(['EVENT', id, event]));
			if (filter.kinds?.includes(ShortTextNote)) {
				if (socket.url() === failingRelay) {
					socket.send(JSON.stringify(['CLOSED', id, 'error: unavailable']));
					return;
				}
				expect(socket.url()).toBe(relay);
				if (filter.until === undefined) {
					liveRequests.push(id);
					sendLive = () => send(live);
				} else if (filter.until > boundary) {
					send(initial);
					await waitForInitialEose;
				} else {
					historyFilters.push(filter);
					switch (historyFilters.length) {
						case 1:
							await waitForFirstResponse;
							socket.send(JSON.stringify(['CLOSED', id, 'error: unavailable']));
							return;
						case 2:
							send(initial);
							send(sameSecond);
							break;
						case 3:
							send(initial);
							send(sameSecond);
							break;
						case 4:
							send(older);
							break;
					}
				}
			}
			socket.send(JSON.stringify(['EOSE', id]));
		});
	});

	await openDeck(page);
	await page.getByRole('button', { name: 'Add column' }).first().click();
	await selectColumnType(page, 'custom_timeline');
	const dialog = page.getByRole('dialog', { name: 'Add column' });
	await dialog.getByLabel('REQ filters').fill(JSON.stringify([filters]));
	await dialog.getByText('Custom', { exact: true }).click();
	for (const url of defaultRelays) {
		await dialog.getByRole('checkbox', { name: url, exact: true }).uncheck();
	}
	await dialog.getByLabel('Custom relays').fill(`${relay}\n${failingRelay}`);
	await dialog.getByRole('button', { name: 'Save' }).click();
	const column = deckColumns(page).first();
	const load = column.getByRole('button', { name: 'Load older posts' });
	await expect(column.getByText(initial.content)).toBeVisible();
	await expect(load).toHaveCount(0);
	finishInitial();
	await expect(load).toBeEnabled();
	expect(historyFilters).toHaveLength(0);

	await load.click();
	await expect(column.getByRole('button', { name: 'Loading older posts…' })).toBeDisabled();
	sendLive();
	await expect(column.getByText(live.content)).toBeVisible();
	finishFirstRequest();
	await expect(column.getByRole('alert')).toHaveText('Could not load older posts. Try again.');
	await expect(column.getByText(initial.content)).toBeVisible();

	await load.click();
	await expect(column.getByText(sameSecond.content)).toBeVisible();
	await expect(column.getByRole('alert')).toHaveCount(0);
	await expect(column.getByText(initial.content)).toHaveCount(1);
	await load.click();
	await expect(load).toBeEnabled();
	await load.click();
	await expect(column.getByText(older.content, { exact: true })).toBeVisible();
	await load.click();
	await expect.poll(() => historyFilters.length).toBe(5);
	await expect(column.getByRole('button', { name: /older posts/ })).toHaveCount(0);
	expect(historyFilters).toEqual(
		[boundary, boundary, boundary, boundary - 1, boundary - 1].map((until) => ({
			...filters,
			limit: 100,
			until
		}))
	);
	expect(liveRequests).toHaveLength(1);
});
