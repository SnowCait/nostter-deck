import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { ChannelCreation, ClientAuth, Reaction, Repost, ShortTextNote } from 'nostr-tools/kinds';
import { decode, neventEncode, nprofileEncode, npubEncode } from 'nostr-tools/nip19';
import { defaultRelays, profileRelays, searchRelays } from '$lib/nostr/relays';
import { fakeRelayConnectionCounts, installFakeNostrRelay } from './helpers/fake-nostr-relay';
import {
	addCustomTimelineColumn,
	addPresetColumn,
	addWebsiteColumn,
	accountSettingsStorageKey,
	columnNames,
	columnOptionsButton,
	deckColumns,
	expectAvatarShapeNotStoredInUiState,
	expectColumnOrder,
	expectColumnMaxWidth,
	expectColumnWidth,
	expectComposerNextToSidebar,
	expectStoredDeckLayoutMode,
	expectFontSizeNotStoredInUiState,
	expectSidebarIconsCentered,
	expectSidebarWidth,
	expectStoredAvatarShape,
	expectStoredChannelColumn,
	expectStoredColumnConfigWidths,
	expectStoredColumnIdsAreOpaque,
	expectStoredFirstColumnDisplay,
	expectStoredCustomTimelineColumn,
	expectStoredFollowingColumn,
	expectStoredFontSize,
	expectStoredSearchColumn,
	expectStoredSidebarCollapsed,
	expectStoredThemePreference,
	expectStoredWebsiteColumn,
	expectThemeNotStoredInUiState,
	fontSizePx,
	iconCenterX,
	mutedUsersStorageKey,
	narrowColumnWidth,
	openDeck,
	readStoredColumns,
	requiredBox,
	selectColumnType,
	selectDropdownOption,
	sidebar,
	sidebarButton,
	sidebarButtonIcon,
	sidebarButtonNames,
	sidebarCenterTolerance,
	sidebarCollapsedWidth,
	sidebarExpandedWidth,
	singleColumnMaxWidth,
	standardColumnWidth,
	wideColumnWidth
} from './helpers/deck-page';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const expectedProfileRelayUrls = [...new Set([...defaultRelays, ...profileRelays])];
const expectedProfileRelayConnections = Object.fromEntries(
	expectedProfileRelayUrls.map((relay) => [relay, 1])
);
const expectedProfileRelayRequestCount = expectedProfileRelayUrls.length;
const contactListAuthorPubkey = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const textEventPubkey = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const accountNpub = npubEncode(textEventPubkey);
const staleContactPubkey = 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc';
const followingRelayHint = 'wss://following.example/';
const contactListNpub = npubEncode(contactListAuthorPubkey);
const contactListNprofile = nprofileEncode({
	pubkey: contactListAuthorPubkey,
	relays: [followingRelayHint]
});
const nostrNpub = 'nostr:npub1424242424242424242424242424242424242424242424242424qamrcaj';
const nostrNprofile =
	'nostr:nprofile1qy28wumn8ghj7un9d3shjtn90psk6urvv5hsqg924242424242424242424242424242424242424242424242424gv3cla6';
const nostrFallbackNpub = 'nostr:npub1lllllllllllllllllllllllllllllllllllllllllllllllllllsq7lrjw';
const nostrNote = 'nostr:note1zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zygsglnzgl';
const nostrNevent =
	'nostr:nevent1qvzqqqqqqypzp242424242424242424242424242424242424242424242424242qy28wumn8ghj7un9d3shjtn90psk6urvv5hsqgq3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyuv4j77';
const nostrNaddr =
	'nostr:naddr1qvzqqqr4gupzp242424242424242424242424242424242424242424242424242qy28wumn8ghj7un9d3shjtn90psk6urvv5hsqpmpwf6xjcmvv5hynj0x';
const imagePreviewUrl = 'https://example.com/image-without-extension';
const linkPreviewUrl = 'https://example.com/article';
const pathPreviewUrl = 'https://example.com/path?from=nostter';
const postEmojiUrl = 'https://example.com/emoji/post.png';
const profileEmojiUrl = 'https://example.com/emoji/profile.png';
const channelEmojiUrl = 'https://example.com/emoji/channel.png';
const composerEmojiUrl = 'https://example.com/emoji/composer-party.png';
const composerEmojiSecondUrl = 'https://example.com/emoji/composer-party-second.png';
const composerEmojiSetAddress = `30030:${textEventPubkey}:party-second`;
const nostterClientTag = [
	'client',
	'nostter deck',
	'31990:83d52b4363d2d1bc5a098de7be67c120bfb7c0cee8efefd8eb6e42372af24689:1782011724356',
	'wss://yabu.me/'
];
const tallPreviewSvg =
	'<svg xmlns="http://www.w3.org/2000/svg" width="120" height="240"><rect width="120" height="240" fill="black"/></svg>';

async function pressKeyboardShortcuts(page: Page) {
	await page.keyboard.down('Shift');
	await page.keyboard.press('Slash');
	await page.keyboard.up('Shift');
}

async function waitForComposerCustomEmojis(picker: Locator) {
	await expect
		.poll(() =>
			picker.evaluate(
				(element) => (element as HTMLElement & { customEmoji?: unknown[] }).customEmoji?.length ?? 0
			)
		)
		.toBe(2);
}

async function dispatchPickerEmoji(
	picker: Locator,
	detail: { unicode?: string; emoji: { name?: string } }
) {
	await picker.evaluate(
		(element, emojiDetail) =>
			element.dispatchEvent(new CustomEvent('emoji-click', { detail: emojiDetail })),
		detail
	);
}

async function horizontalCenter(locator: Locator) {
	await expect(locator).toBeVisible();
	const box = await locator.boundingBox();
	if (!box) {
		throw new Error('Expected a visible element with a bounding box');
	}
	return box.x + box.width / 2;
}

async function expectSidebarAndColumnGroupCentered(page: Page, column: Locator) {
	await expect(column).toBeVisible();
	await expect
		.poll(async () => {
			const sidebarBox = await sidebar(page).boundingBox();
			const columnBox = await column.boundingBox();
			if (!sidebarBox || !columnBox) {
				return Number.NaN;
			}
			const groupCenter = sidebarBox.x + (columnBox.x + columnBox.width - sidebarBox.x) / 2;
			return Math.round(groupCenter);
		})
		.toBe(Math.round(page.viewportSize()?.width ?? 0) / 2);
}

test.describe('nostter deck', () => {
	for (const isLoggedIn of [false, true]) {
		test(`shows application information when ${isLoggedIn ? 'signed in' : 'signed out'}`, async ({
			page
		}) => {
			await openDeck(page, { isLoggedIn });
			await page.getByRole('button', { name: 'Settings' }).click();
			const dialog = page.getByRole('dialog', { name: 'Settings' });
			await expect(dialog.getByText(`nostter deck v${version}`, { exact: true })).toBeVisible();
			const link = dialog.getByRole('link', { name: 'GitHub' });
			await expect(link).toHaveAttribute('href', 'https://github.com/SnowCait/nostter-deck');
			await expect(link).toHaveAttribute('target', '_blank');
			await expect(link).toHaveAttribute('rel', 'external noopener noreferrer');
		});
	}

	test('syncs decks and user interface settings across tabs', async ({ page }) => {
		await openDeck(page);
		const otherPage = await page.context().newPage();
		await openDeck(otherPage);

		await addWebsiteColumn(page, 'example.com');
		await expect(deckColumns(otherPage)).toHaveCount(1);
		await expect(sidebarButton(otherPage, 'example.com')).toBeVisible();

		await page.getByRole('button', { name: 'Collapse sidebar' }).click();
		await expectSidebarWidth(otherPage, sidebarCollapsedWidth);

		await page.getByRole('button', { name: 'Settings' }).click();
		await selectDropdownOption(page, page.getByLabel('Theme'), 'Dark');
		await selectDropdownOption(page, page.getByLabel('Font size'), 'Larger');

		await expect(otherPage.locator('html')).toHaveClass(/dark/);
		await otherPage.getByRole('button', { name: 'Settings' }).click();
		await expect(otherPage.getByLabel('Theme')).toHaveText('Dark');
		await expect(otherPage.getByLabel('Font size')).toHaveText('Larger');

		await otherPage.close();
	});

	test('removes the active account and signer across tabs', async ({ page }) => {
		await openDeck(page, { isLoggedIn: true });
		const otherPage = await page.context().newPage();
		await openDeck(otherPage, { isLoggedIn: true });
		await expect(sidebar(otherPage).getByRole('button', { name: 'Post' })).toBeVisible();

		await otherPage.getByRole('button', { name: 'Add column' }).first().click();
		const addDialog = otherPage.getByRole('dialog', { name: 'Add column' });
		const shortcuts = addDialog.getByRole('group', { name: 'Your account' });
		const filters = '[{"kinds":[42],"limit":5}]';
		await selectColumnType(otherPage, 'timeline_search');
		await addDialog.getByLabel('Search query').fill('keep this query');
		await selectColumnType(otherPage, 'custom_timeline');
		await addDialog.getByLabel('REQ filters').fill(filters);
		const myPosts = shortcuts.getByRole('radio', { name: 'My posts' });
		await myPosts.locator('..').click();
		await expect(myPosts).toBeChecked();

		await sidebar(page).getByRole('button', { name: 'Accounts' }).click();
		await page.getByTestId('account-menu').getByRole('button', { name: 'Remove npub' }).click();
		await page
			.getByRole('dialog', { name: 'Remove account?' })
			.getByRole('button', { name: 'Remove account' })
			.click();

		await expect(shortcuts).toHaveCount(0);
		await expect(addDialog.getByRole('radio', { name: 'Following', exact: true })).toBeChecked();
		await selectColumnType(otherPage, 'timeline_search');
		await expect(addDialog.getByLabel('Search query')).toHaveValue('keep this query');
		await selectColumnType(otherPage, 'custom_timeline');
		await expect(addDialog.getByLabel('REQ filters')).toHaveValue(filters);
		await addDialog.getByRole('button', { name: 'Cancel' }).click();
		await expect(sidebar(otherPage).getByRole('button', { name: 'Post' })).toHaveCount(0);
		await expect(sidebar(otherPage).getByRole('button', { name: 'Log in' })).toBeEnabled();

		await otherPage.close();
	});

	test('renders NIP-30 emoji from each event and rejects HTTP emoji URLs', async ({ page }) => {
		await installFakeNostrRelay(page);
		for (const url of [postEmojiUrl, profileEmojiUrl, channelEmojiUrl]) {
			await page.route(url, async (route) => {
				await route.fulfill({
					status: 200,
					headers: { 'Content-Type': 'image/svg+xml' },
					body: tallPreviewSvg
				});
			});
		}
		await openDeck(page);
		await addCustomTimelineColumn(page);

		const customColumn = deckColumns(page).first();
		const emojiArticle = customColumn
			.locator('article')
			.filter({ hasText: 'Hello from a custom Nostr timeline' });
		await expect(emojiArticle.getByRole('img', { name: ':deck:' })).toHaveAttribute(
			'src',
			postEmojiUrl
		);
		await expect(emojiArticle.getByText(':mixed:')).toBeVisible();

		await emojiArticle
			.getByRole('button', { name: /Open Alice Relay's profile/ })
			.first()
			.click();
		const profileColumn = page.getByTestId('profile-column');
		await expect(profileColumn.getByRole('img', { name: ':profile:' })).toHaveAttribute(
			'src',
			profileEmojiUrl
		);

		await expect(
			customColumn.getByTestId('nostr-quote').getByRole('img', { name: ':channel:' })
		).toHaveAttribute('src', channelEmojiUrl);
	});

	test('shows the initial deck', async ({ page }) => {
		await openDeck(page);

		await expect(page).toHaveTitle('nostter deck');
		await expect(page.getByRole('heading', { name: 'nostter deck' })).toBeVisible();
		await expect(sidebar(page).locator('img[src="/favicon.svg"]')).toHaveCount(1);
		await expect(sidebar(page).getByRole('img', { name: 'nostter deck' })).toHaveAttribute(
			'src',
			'/logo.svg'
		);
		await expectColumnOrder(deckColumns(page), columnNames);
		await expect(sidebar(page).getByRole('button', { name: 'Post' })).toHaveCount(0);
		await expect(sidebar(page).getByTestId('account-avatar')).toHaveCount(0);
	});

	test('keeps page scrolling inside app regions on mobile viewports', async ({ page }) => {
		await installFakeNostrRelay(page);

		for (const viewport of [
			{ width: 390, height: 844 },
			{ width: 844, height: 390 },
			{ width: 768, height: 1024 }
		]) {
			await page.setViewportSize(viewport);
			await openDeck(page, { isLoggedIn: true });
			await expect
				.poll(() =>
					page.evaluate(() => ({
						innerHeight: window.innerHeight,
						documentHeight: document.documentElement.scrollHeight,
						bodyHeight: document.body.scrollHeight,
						mainHeight: document.querySelector('main')?.getBoundingClientRect().height,
						scrollY: window.scrollY
					}))
				)
				.toEqual({
					innerHeight: viewport.height,
					documentHeight: viewport.height,
					bodyHeight: viewport.height,
					mainHeight: viewport.height,
					scrollY: 0
				});
		}

		await page.setViewportSize({ width: 844, height: 390 });
		await page.getByRole('button', { name: 'Settings' }).click();
		const settingsDialog = page.getByRole('dialog', { name: 'Settings' });
		await expect(settingsDialog).toBeVisible();
		await expect
			.poll(() => settingsDialog.evaluate((element) => element.scrollHeight > element.clientHeight))
			.toBe(true);
		await page.getByRole('button', { name: 'Close' }).click();

		await page.getByRole('button', { name: 'Add column' }).first().click();
		await selectColumnType(page, 'custom_timeline');
		const addColumnDialog = page.getByRole('dialog', { name: 'Add column' });
		await expect
			.poll(() =>
				addColumnDialog.evaluate((element) => element.scrollHeight > element.clientHeight)
			)
			.toBe(true);
		await addColumnDialog.getByRole('button', { name: 'Save' }).click();

		const column = deckColumns(page).first();
		await columnOptionsButton(column).click();
		await expect
			.poll(() =>
				column
					.getByTestId('column-settings-scroll')
					.evaluate((element) => element.scrollHeight > element.clientHeight)
			)
			.toBe(true);

		await sidebar(page).getByRole('button', { name: 'Post' }).click();
		await expect
			.poll(() =>
				page
					.getByTestId('compose-panel-scroll')
					.evaluate((element) => element.scrollHeight > element.clientHeight)
			)
			.toBe(true);
		await expect
			.poll(() => sidebar(page).evaluate((element) => element.scrollHeight > element.clientHeight))
			.toBe(true);
		await expect(page).toHaveURL('/');
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
	});

	test('switches between single-column and deck layouts on mobile viewports', async ({ page }) => {
		await installFakeNostrRelay(page);
		await page.setViewportSize({ width: 390, height: 844 });
		await openDeck(page);
		const columns = deckColumns(page);

		await addPresetColumn(page, 'timeline_search');
		await addWebsiteColumn(page, 'example.com');

		await expectSidebarWidth(page, sidebarCollapsedWidth);
		await expectColumnOrder(columns, ['example.com']);
		await expect(page.getByTestId('single-column-nav')).toHaveCount(0);
		await expect(page.getByRole('button', { name: 'Next column' })).toHaveCount(0);

		await page.getByRole('button', { name: 'Expand sidebar' }).click();
		await expectSidebarWidth(page, sidebarExpandedWidth);
		await expect(sidebar(page).getByText('Add column')).toBeVisible();
		await page.mouse.click(320, 20);
		await expectSidebarWidth(page, sidebarCollapsedWidth);

		await sidebarButton(page, 'Search: nostter').click();
		await expectColumnOrder(columns, ['Search: nostter']);

		await page.getByRole('button', { name: 'Expand sidebar' }).click();
		await sidebarButton(page, 'example.com').click();
		await expectSidebarWidth(page, sidebarCollapsedWidth);
		await expectColumnOrder(columns, ['example.com']);

		await page.getByRole('button', { name: 'Deck layout' }).click();
		await expectColumnOrder(columns, ['Search: nostter', 'example.com']);
		await expectStoredDeckLayoutMode(page, 'deck');

		await page.getByRole('button', { name: 'Single column layout' }).dispatchEvent('click');
		await expectColumnOrder(columns, ['example.com']);
		await expectStoredDeckLayoutMode(page, 'single');
	});

	test('limits manually selected single-column layout width on desktop', async ({ page }) => {
		await installFakeNostrRelay(page);
		await page.setViewportSize({ width: 1280, height: 800 });
		await openDeck(page);
		const columns = deckColumns(page);

		await addPresetColumn(page, 'timeline_search');
		await addWebsiteColumn(page, 'example.com');
		await expectColumnOrder(columns, ['Search: nostter', 'example.com']);

		await page.getByRole('button', { name: 'Single column layout' }).dispatchEvent('click');
		await expectColumnOrder(columns, ['example.com']);
		await expectColumnMaxWidth(columns.first(), singleColumnMaxWidth);
		await expectSidebarAndColumnGroupCentered(page, columns.first());
		await expect(page.getByTestId('single-column-nav')).toHaveCount(0);
	});

	test('shows detail columns as the single mobile column and restores the source column', async ({
		page
	}) => {
		await installFakeNostrRelay(page);
		await page.setViewportSize({ width: 390, height: 844 });
		await openDeck(page);
		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [ShortTextNote], search: 'thread-entry' }]
		});

		const sourceColumn = deckColumns(page).first();
		await expect(sourceColumn.getByText('Direct thread reply')).toBeVisible();
		await sourceColumn
			.getByText('Direct thread reply')
			.locator('xpath=ancestor::article')
			.getByRole('button', { name: 'Open thread' })
			.click();

		await expect(deckColumns(page)).toHaveCount(1);
		const threadColumn = page.getByTestId('thread-column');
		await expect(threadColumn).toBeVisible();
		await expect(threadColumn.getByText('Direct thread reply')).toBeVisible();

		await threadColumn.getByRole('button', { name: 'Close' }).click();
		await expect(page.getByTestId('thread-column')).toHaveCount(0);
		await expectColumnOrder(deckColumns(page), ['Custom timeline']);
		await expect(deckColumns(page).first().getByText('Direct thread reply')).toBeVisible();
	});

	test('adds, moves, and deletes a column', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		const columns = deckColumns(page);

		await addPresetColumn(page, 'timeline_search');
		await addWebsiteColumn(page, 'example.com');

		await expectColumnOrder(columns, ['Search: nostter', 'example.com']);
		await expect(sidebarButtonIcon(page, 'Search: nostter')).toBeVisible();
		await expect(sidebarButtonIcon(page, 'example.com')).toBeVisible();

		const addedColumn = columns.nth(1);
		await columnOptionsButton(addedColumn).click();
		await addedColumn.getByRole('button', { name: 'Move column left' }).click();

		await expectColumnOrder(columns, ['example.com', 'Search: nostter']);

		await columns.first().getByRole('button', { name: 'Move column right' }).click();
		await expectColumnOrder(columns, ['Search: nostter', 'example.com']);

		await columns.nth(1).getByRole('button', { name: 'Delete column' }).click();
		await expectColumnOrder(columns, ['Search: nostter']);
	});

	test('reorders columns by dragging sidebar icons', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		const columns = deckColumns(page);

		await addPresetColumn(page, 'timeline_search');
		await addWebsiteColumn(page, 'example.com');
		await expectColumnOrder(columns, ['Search: nostter', 'example.com']);

		const sidebarColumns = sidebar(page).getByTestId('sidebar-column');
		const searchSidebarColumn = sidebarButton(page, 'Search: nostter');
		const websiteSidebarColumn = sidebarButton(page, 'example.com');
		const searchDragHandle = searchSidebarColumn.getByTestId('sidebar-column-drag-handle');
		await expect(searchDragHandle).toHaveCSS('cursor', 'pointer');
		await searchDragHandle.dispatchEvent('dragstart');
		await expect(searchDragHandle).toHaveCSS('cursor', 'grabbing');
		await searchDragHandle.dispatchEvent('dragend');
		await expect(searchDragHandle).toHaveCSS('cursor', 'pointer');
		const websiteBox = await websiteSidebarColumn.boundingBox();
		expect(websiteBox).not.toBeNull();

		await searchDragHandle.dragTo(websiteSidebarColumn, {
			targetPosition: { x: websiteBox!.width / 2, y: websiteBox!.height - 1 }
		});

		await expectColumnOrder(columns, ['example.com', 'Search: nostter']);
		await expect(sidebarColumns).toHaveText(['example.com', 'Search: nostter']);

		const sidebarBackground = await sidebar(page).evaluate(
			(element) => getComputedStyle(element).backgroundColor
		);
		await websiteSidebarColumn.click();
		const activeIndicator = websiteSidebarColumn.getByTestId('sidebar-column-active-indicator');
		const inactiveIndicator = searchSidebarColumn.getByTestId('sidebar-column-active-indicator');
		await expect(websiteSidebarColumn).toHaveAttribute('aria-current', 'page');
		expect(
			await activeIndicator.evaluate((element) => getComputedStyle(element).backgroundColor)
		).not.toBe('rgba(0, 0, 0, 0)');
		await expect(inactiveIndicator).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');

		await page.reload();
		await expectColumnOrder(columns, ['example.com', 'Search: nostter']);
		await expect(sidebarColumns).toHaveText(['example.com', 'Search: nostter']);
		await expect(sidebar(page)).toHaveCSS('background-color', sidebarBackground);

		await page.getByRole('button', { name: 'Collapse sidebar' }).click();
		await expectSidebarWidth(page, sidebarCollapsedWidth);
		const collapsedWebsiteColumn = sidebarButton(page, 'example.com');
		const collapsedWebsiteBox = await collapsedWebsiteColumn.boundingBox();
		expect(collapsedWebsiteBox).not.toBeNull();

		await sidebarButton(page, 'Search: nostter')
			.getByTestId('sidebar-column-drag-handle')
			.dragTo(collapsedWebsiteColumn, {
				targetPosition: { x: collapsedWebsiteBox!.width / 2, y: 1 }
			});

		await expectColumnOrder(columns, ['Search: nostter', 'example.com']);
		await expect(sidebarColumns).toHaveText(['Search: nostter', 'example.com']);

		await sidebarButton(page, 'Search: nostter').click();
		await expect(sidebarButton(page, 'Search: nostter')).toHaveAttribute('aria-current', 'page');
		expect(
			await sidebarButton(page, 'Search: nostter')
				.getByTestId('sidebar-column-active-indicator')
				.evaluate((element) => getComputedStyle(element).backgroundColor)
		).not.toBe('rgba(0, 0, 0, 0)');
	});

	test('shows the right edge add UI only while there are no columns', async ({ page }) => {
		await openDeck(page);

		const addColumnDialog = page.getByRole('dialog', { name: 'Add column' });
		const addColumnPlaceholder = page.getByTestId('column-add-placeholder');

		await addColumnPlaceholder.getByText('Add column').click();
		await expect(addColumnDialog).toHaveCount(0);

		await addColumnPlaceholder.getByRole('button', { name: 'Add column' }).click();
		await expect(addColumnDialog).toBeVisible();
		const columnTypeRadios = addColumnDialog
			.getByRole('radiogroup', { name: 'Column type' })
			.getByRole('radio');
		const columnTypes = [
			'Following',
			'Search',
			'Channel',
			'User Posts',
			'Notifications',
			'Custom timeline',
			'Website'
		];
		await expect(columnTypeRadios).toHaveCount(columnTypes.length);
		for (const name of columnTypes) {
			await expect(addColumnDialog.getByRole('radio', { name, exact: true })).toBeVisible();
		}

		await selectColumnType(page, 'website');
		await page.getByLabel('Website URL').fill('example.com');
		await addColumnDialog.getByRole('button', { name: 'Save' }).click();
		await expect(addColumnPlaceholder).toHaveCount(0);

		const column = deckColumns(page).first();
		await columnOptionsButton(column).click();
		await column.getByRole('button', { name: 'Delete column' }).click();
		await expect(addColumnPlaceholder).toBeVisible();
	});

	test('closes the column add dialog from the backdrop only', async ({ page }) => {
		await openDeck(page);

		await page.getByRole('button', { name: 'Add column' }).first().click();
		const addColumnDialog = page.getByRole('dialog', { name: 'Add column' });
		await expect(addColumnDialog).toBeVisible();

		await addColumnDialog.click();
		await expect(addColumnDialog).toBeVisible();

		await page.mouse.click(10, 10);
		await expect(addColumnDialog).toHaveCount(0);
	});

	test('cancels the column add dialog without saving', async ({ page }) => {
		await openDeck(page);

		const addColumnButton = page.getByRole('button', { name: 'Add column' }).first();
		await addColumnButton.click();
		const addColumnDialog = page.getByRole('dialog', { name: 'Add column' });
		await selectColumnType(page, 'website');
		await addColumnDialog.getByLabel('Website URL').fill('https://example.com');
		await addColumnDialog.getByRole('button', { name: 'Cancel' }).click();

		await expect(addColumnDialog).toHaveCount(0);
		await expect(deckColumns(page)).toHaveCount(0);
		await expect(addColumnButton).toBeFocused();
	});

	test('adds and persists a website column', async ({ page }) => {
		await openDeck(page);
		const columns = deckColumns(page);

		await page.getByRole('button', { name: 'Add column' }).first().click();
		await expect(page.getByLabel('Website URL')).toHaveCount(0);

		await selectColumnType(page, 'website');
		const saveButton = page.getByRole('button', { name: 'Save' });
		const urlInput = page.getByLabel('Website URL');
		await expect(urlInput).toBeVisible();
		await expect(saveButton).toBeDisabled();

		await urlInput.fill('http://example.com');
		await expect(saveButton).toBeDisabled();

		await urlInput.fill('example.com');
		await expect(saveButton).toBeEnabled();
		await saveButton.click();

		const websiteColumn = columns.first();
		await expectColumnOrder(columns, [...columnNames, 'example.com']);
		await expectColumnWidth(websiteColumn, standardColumnWidth);
		await expect(websiteColumn.locator('iframe')).toHaveAttribute('src', 'https://example.com/');
		await expect(websiteColumn.getByRole('link')).toHaveCount(0);
		await expectStoredWebsiteColumn(page, 'https://example.com/');
		await expectStoredColumnIdsAreOpaque(page);

		await page.reload();
		await expectColumnOrder(columns, [...columnNames, 'example.com']);
		await expect(columns.first().locator('iframe')).toHaveAttribute('src', 'https://example.com/');
	});

	test('adds regular presets for the active account through the column shortcuts', async ({
		page
	}) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		const addColumn = page.getByRole('button', { name: 'Add column' }).first();
		const dialog = page.getByRole('dialog', { name: 'Add column' });
		const shortcuts = dialog.getByRole('group', { name: 'Your account' });
		const following = dialog.getByRole('radio', { name: 'Following', exact: true });
		const save = dialog.getByRole('button', { name: 'Save' });

		await addColumn.click();
		await expect(following).toBeChecked();
		await expect(shortcuts).toHaveCount(0);
		await expect(save).toBeDisabled();
		await dialog.getByRole('button', { name: 'Cancel' }).click();

		await openDeck(page, { isLoggedIn: true });
		await page.getByRole('button', { name: 'Add column' }).first().click();
		await expect(following).toBeChecked();
		const myPosts = shortcuts.getByRole('radio', { name: 'My posts' });
		await myPosts.locator('..').click();
		await expect(following).not.toBeChecked();
		await following.locator('..').click();
		await expect(myPosts).not.toBeChecked();
		await expect(dialog.getByLabel('npub or nprofile')).toBeVisible();
		await expect(save).toBeDisabled();
		await myPosts.locator('..').click();
		await dialog.getByRole('button', { name: 'Cancel' }).click();
		await expect(deckColumns(page)).toHaveCount(0);

		const presets = [
			{ label: 'My following', config: { sourceKey: 'timeline_following' } },
			{
				label: 'My posts',
				config: { sourceKey: 'timeline_user_posts', includeReplies: true, includeReposts: true }
			},
			{
				label: 'My notifications',
				config: { sourceKey: 'nav_notifications', includeOwnEvents: false }
			}
		];
		for (const [index, { label }] of presets.entries()) {
			await addColumn.click();
			await expect(following).toBeChecked();
			const shortcut = shortcuts.getByRole('radio', { name: label });
			await shortcut.locator('..').click();
			await expect(shortcut).toBeChecked();
			await expect(dialog.getByRole('textbox')).toHaveCount(0);
			await expect(dialog.getByText('Relays', { exact: true })).toHaveCount(0);
			await expect(save).toBeEnabled();
			await expect(deckColumns(page)).toHaveCount(index);
			await save.click();
			await expect(deckColumns(page)).toHaveCount(index + 1);
		}

		const pubkey = 'a'.repeat(64);
		await expect
			.poll(() => readStoredColumns(page))
			.toEqual(
				presets.map(({ config }) =>
					expect.objectContaining({
						...config,
						type: 'timeline',
						timelineKind: 'preset',
						width: 'standard',
						pubkey,
						relays: { type: 'nip65', pubkey }
					})
				)
			);
	});

	test('adds, edits, and restores a Following Timeline column', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		const columns = deckColumns(page);

		await page.getByRole('button', { name: 'Add column' }).first().click();
		const addDialog = page.getByRole('dialog', { name: 'Add column' });
		await expect(addDialog.getByRole('radio', { name: 'Following', exact: true })).toBeChecked();
		const targetInput = addDialog.getByLabel('npub or nprofile');
		const saveButton = addDialog.getByRole('button', { name: 'Save' });
		await expect(targetInput).toBeVisible();
		await expect(saveButton).toBeDisabled();

		await targetInput.fill('not-a-profile');
		await expect(saveButton).toBeDisabled();

		await targetInput.fill(contactListNprofile);
		await expect(saveButton).toBeEnabled();
		await saveButton.click();

		const followingColumn = columns.first();
		const defaultTitle = `Following: ${contactListNpub.slice(0, 12)}`;
		await expectColumnOrder(columns, [...columnNames, defaultTitle]);
		await expect(followingColumn.getByText('Hello from a custom Nostr timeline')).toBeVisible();
		await expectStoredFollowingColumn(page, contactListAuthorPubkey, {
			type: 'nip65',
			pubkey: contactListAuthorPubkey
		});
		await expect
			.poll(async () => fakeRelayConnectionCounts(page, [...defaultRelays, ...profileRelays]))
			.toEqual(
				Object.fromEntries(
					[...new Set([...defaultRelays, ...profileRelays])].map((relay) => [relay, 1])
				)
			);
		await expect
			.poll(async () =>
				page.evaluate(
					(address) => window.__nostterFakeRelayAddressRequests?.[address] ?? 0,
					`3:${contactListAuthorPubkey}:`
				)
			)
			.toBe([...new Set([...defaultRelays, ...profileRelays])].length);
		await expect
			.poll(async () =>
				page.evaluate(
					(key) => window.__nostterFakeRelayTimelineAuthorRequests?.[key] ?? 0,
					[textEventPubkey, contactListAuthorPubkey].sort().join(',')
				)
			)
			.toBeGreaterThan(0);

		await columnOptionsButton(followingColumn).click();
		const editInput = followingColumn.getByLabel('npub or nprofile');
		await expect(editInput).toHaveValue(contactListNpub);
		await editInput.fill(contactListNpub);
		await followingColumn.getByRole('button', { name: 'Save' }).click();
		await expect(followingColumn.getByLabel('npub or nprofile')).toHaveCount(0);
		await expectStoredFollowingColumn(page, contactListAuthorPubkey, {
			type: 'nip65',
			pubkey: contactListAuthorPubkey
		});

		await page.reload();
		await expectColumnOrder(columns, [...columnNames, defaultTitle]);
		await expect(followingColumn.getByText('Hello from a custom Nostr timeline')).toBeVisible();
		await expectStoredFollowingColumn(page, contactListAuthorPubkey, {
			type: 'nip65',
			pubkey: contactListAuthorPubkey
		});
	});

	test('adds, edits, and persists a search preset column', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		const columns = deckColumns(page);

		await page.getByRole('button', { name: 'Add column' }).first().click();
		await selectColumnType(page, 'timeline_search');
		const addDialog = page.getByRole('dialog', { name: 'Add column' });
		const searchInput = addDialog.getByLabel('Search query');
		const saveButton = addDialog.getByRole('button', { name: 'Save' });
		await expect(searchInput).toBeVisible();
		await expect(saveButton).toBeDisabled();

		await searchInput.fill('nostter');
		await expect(saveButton).toBeEnabled();
		await saveButton.click();

		const searchColumn = columns.first();
		await expectColumnOrder(columns, [...columnNames, 'Search: nostter']);
		await expect(searchColumn.getByText('Hello from a custom Nostr timeline')).toBeVisible();
		await expectStoredSearchColumn(page, 'nostter');
		await expect
			.poll(async () => fakeRelayConnectionCounts(page, searchRelays))
			.toEqual(Object.fromEntries(searchRelays.map((relay) => [relay, 1])));
		await expect
			.poll(async () => page.evaluate(() => window.__nostterFakeRelaySearchRequests?.nostter ?? 0))
			.toBe(searchRelays.length);

		await columnOptionsButton(searchColumn).click();
		const editInput = searchColumn.getByLabel('Search query');
		await expect(editInput).toHaveValue('nostter');
		await editInput.fill('edited');
		await expect(
			page.evaluate(() => window.__nostterFakeRelaySearchRequests?.edited ?? 0)
		).resolves.toBe(0);
		await expect(
			searchColumn.getByText('Edited search result from a Nostr search relay')
		).toHaveCount(0);

		await searchColumn.getByRole('button', { name: 'Save' }).click();
		await expect(searchColumn.getByLabel('Search query')).toHaveCount(0);
		await expectColumnOrder(columns, [...columnNames, 'Search: edited']);
		await expect(sidebarButton(page, 'Search: edited')).toBeVisible();
		await expect(
			searchColumn.getByText('Edited search result from a Nostr search relay')
		).toBeVisible();
		await expectStoredSearchColumn(page, 'edited');
		await expect
			.poll(async () => page.evaluate(() => window.__nostterFakeRelaySearchRequests?.edited ?? 0))
			.toBe(searchRelays.length);

		await page.reload();
		await expectColumnOrder(columns, [...columnNames, 'Search: edited']);
		await expect(
			searchColumn.getByText('Edited search result from a Nostr search relay')
		).toBeVisible();
		await expectStoredSearchColumn(page, 'edited');
	});

	test('adds and persists a channel preset column', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		const columns = deckColumns(page);
		const channelId = '4'.repeat(64);
		const channelRelay = 'wss://channel-custom.example/';

		await addPresetColumn(page, 'timeline_channel', {
			channelTarget: channelId,
			customRelays: channelRelay
		});

		await expectColumnOrder(columns, [
			...columnNames,
			`Channel: ${neventEncode({ id: channelId }).slice(0, 17)}`
		]);
		await expectStoredChannelColumn(page, channelId, {
			type: 'custom',
			urls: expect.arrayContaining([...defaultRelays, channelRelay])
		});

		await page.reload();
		await expectColumnOrder(columns, [
			...columnNames,
			`Channel: ${neventEncode({ id: channelId }).slice(0, 17)}`
		]);
		await expectStoredChannelColumn(page, channelId, {
			type: 'custom',
			urls: expect.arrayContaining([...defaultRelays, channelRelay])
		});
	});

	test('changes default preset relays to account and custom relays', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page, { isLoggedIn: true });
		const columns = deckColumns(page);
		const channelId = '4'.repeat(64);
		const customRelay = 'wss://relay-settings.example/';

		await addPresetColumn(page, 'timeline_channel', { channelTarget: channelId });

		const channelColumn = columns.first();
		await expectColumnOrder(columns, [`Channel: ${neventEncode({ id: channelId }).slice(0, 17)}`]);
		await expectStoredChannelColumn(page, channelId);

		await columnOptionsButton(channelColumn).click();
		await expect(channelColumn.getByLabel('Channel ID')).toHaveValue(
			neventEncode({ id: channelId })
		);
		await channelColumn.getByLabel('Channel ID').fill(channelId);
		await expect(channelColumn.getByLabel('Channel ID')).toHaveValue(channelId);
		await channelColumn.getByText('Account', { exact: true }).click();
		await channelColumn.getByRole('button', { name: 'Save' }).click();
		await expectStoredChannelColumn(page, channelId, {
			type: 'nip65',
			pubkey: textEventPubkey
		});
		await expectColumnOrder(columns, [`Channel: ${neventEncode({ id: channelId }).slice(0, 17)}`]);

		await columnOptionsButton(channelColumn).click();
		await channelColumn.getByText('Default', { exact: true }).click();
		await channelColumn.getByRole('button', { name: 'Save' }).click();
		await expectStoredChannelColumn(page, channelId);

		await columnOptionsButton(channelColumn).click();
		await channelColumn.getByText('Custom', { exact: true }).click();
		await expect(channelColumn.getByLabel('Custom relays')).toBeVisible();
		await channelColumn.getByRole('button', { name: 'Save' }).click();
		await expectStoredChannelColumn(page, channelId, {
			type: 'custom',
			urls: expect.arrayContaining([...defaultRelays])
		});

		await columnOptionsButton(channelColumn).click();
		await expect(channelColumn.getByRole('radio', { name: 'Custom', exact: true })).toBeChecked();
		await channelColumn.getByLabel('Custom relays').fill(customRelay);
		await channelColumn.getByRole('button', { name: 'Save' }).click();
		await expectStoredChannelColumn(page, channelId, {
			type: 'custom',
			urls: expect.arrayContaining([...defaultRelays, customRelay])
		});
		await expectColumnOrder(columns, [`Channel: ${neventEncode({ id: channelId }).slice(0, 17)}`]);
	});

	test('changes and persists column title and icon', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		const columns = deckColumns(page);

		await addPresetColumn(page, 'timeline_search');
		const searchColumn = columns.first();
		await expectColumnOrder(columns, ['Search: nostter']);

		await columnOptionsButton(searchColumn).click();
		await searchColumn.getByLabel('Column title').fill('My search');
		await expectColumnOrder(columns, ['My search']);

		const iconGroup = searchColumn.getByRole('group', { name: 'Column icon' });
		await expect(iconGroup.getByRole('button').first()).toHaveAttribute('aria-label', 'Default');
		await expect(iconGroup.getByRole('button', { name: 'Search' })).toHaveCount(0);
		await iconGroup.getByRole('button', { name: 'Radio' }).click();
		await expect(searchColumn.locator('header svg').first()).toHaveClass(/lucide-radio/);
		await expect(sidebarButtonIcon(page, 'My search')).toHaveClass(/lucide-radio/);
		await expectStoredFirstColumnDisplay(page, { title: 'My search', icon: 'radio' });

		await page.reload();
		await expectColumnOrder(columns, ['My search']);
		await expect(sidebarButtonIcon(page, 'My search')).toHaveClass(/lucide-radio/);
		await columnOptionsButton(searchColumn).click();
		await expect(searchColumn.getByLabel('Column title')).toHaveValue('My search');
		await expect(
			searchColumn
				.getByRole('group', { name: 'Column icon' })
				.getByRole('button', { name: 'Radio' })
		).toHaveAttribute('aria-pressed', 'true');

		await searchColumn.getByLabel('Column title').fill('   ');
		await expectColumnOrder(columns, ['Search: nostter']);
		await expectStoredFirstColumnDisplay(page, { icon: 'radio' });

		await searchColumn
			.getByRole('group', { name: 'Column icon' })
			.getByRole('button', { name: 'Default' })
			.click();
		await expect(sidebarButtonIcon(page, 'Search: nostter')).toHaveClass(/lucide-search/);
		await expectStoredFirstColumnDisplay(page, {});
	});

	test('changes a default custom timeline column to custom relays from settings', async ({
		page
	}) => {
		const pageErrors: string[] = [];
		page.on('pageerror', (error) => pageErrors.push(error.message));
		await installFakeNostrRelay(page);
		await openDeck(page);
		const columns = deckColumns(page);
		const customRelay = 'wss://relay-settings.example/';

		await addCustomTimelineColumn(page);

		const customColumn = columns.first();
		await expectColumnOrder(columns, ['Custom timeline']);
		await expectStoredCustomTimelineColumn(page);

		await columnOptionsButton(customColumn).click();
		await expect(customColumn.getByRole('radio', { name: 'Default', exact: true })).toBeChecked();
		await customColumn.getByText('Custom', { exact: true }).click();
		await expect(customColumn.getByLabel('Custom relays')).toBeVisible();
		await customColumn.getByLabel('Custom relays').fill(customRelay);
		await customColumn.getByRole('button', { name: 'Save' }).click();

		await expect(customColumn.getByLabel('REQ filters')).toBeHidden();
		await expectColumnOrder(columns, ['Custom timeline']);
		await expectStoredCustomTimelineColumn(page, undefined, {
			type: 'custom',
			urls: expect.arrayContaining([...defaultRelays, customRelay])
		});
		await expect(pageErrors).toEqual([]);

		await columnOptionsButton(customColumn).click();
		await expect(customColumn.getByRole('radio', { name: 'Custom', exact: true })).toBeChecked();
		await expect(customColumn.getByLabel('Custom relays')).toHaveValue(customRelay);
		await expect(pageErrors).toEqual([]);
	});

	test('adds and persists a custom timeline column', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		await page.route(imagePreviewUrl, async (route) => {
			await route.fulfill({
				status: 200,
				headers: { 'Content-Type': 'image/svg+xml' },
				body: route.request().method() === 'HEAD' ? undefined : tallPreviewSvg
			});
		});
		for (const url of [linkPreviewUrl, pathPreviewUrl]) {
			await page.route(url, async (route) => {
				await route.fulfill({
					status: 200,
					headers: { 'Content-Type': 'text/html' },
					body:
						route.request().method() === 'HEAD'
							? undefined
							: '<!doctype html><title>Example</title>'
				});
			});
		}
		const columns = deckColumns(page);

		await page.getByRole('button', { name: 'Add column' }).first().click();
		await expect(page.getByLabel('REQ filters')).toHaveCount(0);

		await selectColumnType(page, 'custom_timeline');
		const saveButton = page.getByRole('button', { name: 'Save' });
		const filtersInput = page.getByLabel('REQ filters');
		const customRelaysInput = page.getByLabel('Custom relays');
		await expect(filtersInput).toBeVisible();
		await expect(filtersInput).toHaveValue('[{"kinds":[1]}]');
		await expect(page.getByText(/kind:pubkey:identifier/)).toHaveCount(0);
		await page.getByRole('button', { name: /kind:pubkey:identifier/ }).click();
		await expect(page.getByText(/kind:pubkey:identifier/)).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByText(/kind:pubkey:identifier/)).toHaveCount(0);
		await expect(page.getByRole('radio', { name: 'Default', exact: true })).toBeChecked();
		await page
			.getByRole('dialog', { name: 'Add column' })
			.getByText('Custom', { exact: true })
			.click();
		await expect(page.getByLabel('wss://relay.damus.io/')).toBeChecked();
		await expect(page.getByLabel('wss://nos.lol/')).toBeChecked();
		await expect(customRelaysInput).toHaveValue('');
		await expect(saveButton).toBeEnabled();

		await filtersInput.fill('[{"kinds":[1],"limit":5}]');
		await expect(saveButton).toBeEnabled();

		await customRelaysInput.fill('https://relay.example.com');
		await expect(saveButton).toBeDisabled();

		await customRelaysInput.fill('ws://relay.example.com');
		await expect(saveButton).toBeDisabled();

		await customRelaysInput.fill('');
		await expect(saveButton).toBeEnabled();
		await saveButton.click();

		const customColumn = columns.first();
		await expectColumnOrder(columns, [...columnNames, 'Custom timeline']);
		await expectColumnWidth(customColumn, standardColumnWidth);
		await expect(customColumn.getByText('Hello from a custom Nostr timeline')).toBeVisible();
		await expect(customColumn.getByText('Alice Relay', { exact: true }).first()).toBeVisible();
		const profileAvatar = customColumn.getByTestId('post-avatar').first();
		await expect(profileAvatar).toBeVisible();
		await profileAvatar.dispatchEvent('error');
		await expect(profileAvatar.locator('img')).toHaveCount(0);
		await expect(profileAvatar).toHaveText('A');
		await expect(profileAvatar).toHaveClass(/rounded-full/);
		await expect(customColumn.getByText('#nostter')).toHaveCount(1);
		await expect(customColumn.getByText('Hello from a custom Nostr timeline')).toHaveCount(1);
		const postArticle = customColumn.locator('article').first();
		const imagePreviews = postArticle.locator(
			`button[data-testid="url-preview"][data-url="${imagePreviewUrl}"]`
		);
		await expect(imagePreviews).toHaveCount(2);
		await expect(imagePreviews.first().locator(`img[src="${imagePreviewUrl}"]`)).toBeVisible();
		const linkPreview = postArticle.locator(
			`a[data-testid="url-preview"][href="${linkPreviewUrl}"]`
		);
		const pathPreview = postArticle.locator(
			`a[data-testid="url-preview"][href="${pathPreviewUrl}"]`
		);
		await expect(linkPreview).toBeVisible();
		await expect(pathPreview).toBeVisible();
		await expect(pathPreview).toHaveAttribute('target', '_blank');
		await expect(pathPreview).toHaveAttribute('rel', 'external noopener noreferrer');
		await expect(pathPreview).toContainText('Example');
		const imagePreviewBox = await imagePreviews.first().boundingBox();
		const imageBox = await imagePreviews.first().locator('img').boundingBox();
		const linkPreviewBox = await linkPreview.boundingBox();
		expect(imagePreviewBox).not.toBeNull();
		expect(imageBox).not.toBeNull();
		expect(linkPreviewBox).not.toBeNull();
		expect(Math.abs(imagePreviewBox!.width - imageBox!.width)).toBeLessThanOrEqual(2);
		expect(Math.abs(imagePreviewBox!.height - imageBox!.height)).toBeLessThanOrEqual(2);
		expect(imagePreviewBox!.height).toBeGreaterThan(180);
		expect(imagePreviewBox!.width / imagePreviewBox!.height).toBeCloseTo(0.5, 1);
		expect(linkPreviewBox!.height).toBe(192);
		await expect
			.poll(async () => {
				const [imagePreviewWidth, linkPreviewWidth] = await Promise.all([
					imagePreviews.first().evaluate((element) => element.clientWidth),
					linkPreview.evaluate((element) => element.clientWidth)
				]);
				return imagePreviewWidth < linkPreviewWidth;
			})
			.toBe(true);
		await imagePreviews.first().click();
		const imageViewer = page.getByRole('dialog', { name: 'Image viewer' });
		await expect(imageViewer).toBeVisible();
		await expect(imageViewer.getByText('1 of 2')).toBeVisible();
		await expect(imageViewer.locator(`img[src="${imagePreviewUrl}"]`)).toBeVisible();
		await expect(imageViewer.getByRole('button', { name: 'Previous image' })).toBeHidden();
		await expect(imageViewer.getByRole('button', { name: 'Next image' })).toBeVisible();
		await expect(imageViewer.getByRole('link', { name: 'Open original image' })).toHaveAttribute(
			'href',
			imagePreviewUrl
		);
		await expect(imageViewer.getByRole('link', { name: 'Open original image' })).toHaveAttribute(
			'target',
			'_blank'
		);
		await imageViewer.getByRole('button', { name: 'Next image' }).click();
		await expect(imageViewer.getByText('2 of 2')).toBeVisible();
		await page.keyboard.press('ArrowLeft');
		await expect(imageViewer.getByText('1 of 2')).toBeVisible();
		const swipeArea = imageViewer.getByRole('group', { name: 'Image viewer' });
		await swipeArea.evaluate((element) => {
			for (const [type, clientX] of [
				['touchstart', 300],
				['touchend', 100]
			] as const) {
				const event = new Event(type, { bubbles: true });
				Object.defineProperty(event, 'changedTouches', { value: [{ clientX }] });
				element.dispatchEvent(event);
			}
		});
		await expect(imageViewer.getByText('2 of 2')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(imageViewer).toBeHidden();
		await expect(postArticle.getByRole('link', { name: 'www.example.com' })).toHaveCount(0);
		await expect(postArticle.getByRole('link', { name: /^npub/ })).toHaveCount(0);
		await expect(postArticle.getByRole('button', { name: 'Show more' })).toHaveCount(0);
		const nostrReferenceArticle = customColumn
			.locator('article')
			.filter({ hasText: 'NIP-21 references' });
		for (const nostrUri of [nostrNpub, nostrNprofile]) {
			await expect(nostrReferenceArticle.locator(`a[href="${nostrUri}"]`)).toHaveCount(0);
		}
		const profileMentions = nostrReferenceArticle
			.getByTestId('post-body')
			.getByRole('button', { name: "Open Alice Relay's profile" });
		await expect(profileMentions).toHaveCount(2);
		await expect(profileMentions.first()).toHaveText('@Alice Relay');
		await expect(profileMentions.last()).toHaveText('@Alice Relay');
		await expect(
			nostrReferenceArticle
				.getByTestId('post-body')
				.getByRole('button', { name: "Open npub1lllllll's profile" })
		).toHaveText('@npub1lllllll');
		const quoteCards = nostrReferenceArticle.getByTestId('nostr-quote');
		await expect(quoteCards).toHaveCount(4);
		await expect(quoteCards.filter({ hasText: 'Quoted short text note' })).toHaveCount(2);
		await expect(quoteCards.filter({ hasText: 'Quoted channel message' })).toHaveCount(1);
		await expect(quoteCards.filter({ hasText: 'nostr:nevent1qqsrx' })).toHaveCount(1);
		await expect
			.poll(() =>
				page.evaluate(
					(eventId) => window.__nostterFakeRelayEventIdRequests?.[eventId] ?? 0,
					'1'.repeat(64)
				)
			)
			.toBe(3);

		for (const profileMention of [profileMentions.first(), profileMentions.last()]) {
			await profileMention.click();
			const profileColumn = page.getByTestId('profile-column');
			await expect(profileColumn).toBeVisible();
			await expect(profileColumn.getByRole('heading', { name: 'Alice Relay' })).toBeVisible();
			await profileMention.click();
			await expect(profileColumn).toHaveCount(0);
		}
		await expect(quoteCards.filter({ hasText: 'Quoted short text note' })).toHaveCount(2);
		await expect(customColumn.locator(`a[href="${nostrFallbackNpub}"]`)).toHaveCount(0);
		await expect
			.poll(async () =>
				quoteCards.evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect().height))
			)
			.toEqual([112, 112, 112, 112]);
		await expect(nostrReferenceArticle.locator(`a[href="${nostrNote}"]`)).toHaveCount(0);
		await expect(nostrReferenceArticle.locator(`a[href="${nostrNevent}"]`)).toHaveCount(0);
		await expect(nostrReferenceArticle.getByRole('button', { name: 'Open thread' })).toHaveCount(2);
		await expect(nostrReferenceArticle.locator(`a[href="${nostrNaddr}"]`)).toHaveText(nostrNaddr);
		await expect
			.poll(() =>
				page.evaluate(
					(eventId) => window.__nostterFakeRelayEventIdRequests?.[eventId] ?? 0,
					'1'.repeat(64)
				)
			)
			.toBe(3);
		const longPostArticle = customColumn
			.locator('article')
			.filter({ hasText: 'Long post starts here' });
		const longPostBody = longPostArticle.getByTestId('post-body');
		await expect(longPostArticle.getByRole('button', { name: 'Show more' })).toBeVisible();
		const collapsedBodyHeight = await longPostBody.evaluate((element) => element.clientHeight);
		expect(collapsedBodyHeight).toBeLessThanOrEqual(192);
		await longPostArticle.getByRole('button', { name: 'Show more' }).click();
		await expect(longPostArticle.getByRole('button', { name: 'Show less' })).toBeVisible();
		await expect
			.poll(async () => longPostBody.evaluate((element) => element.clientHeight))
			.toBeGreaterThan(collapsedBodyHeight);
		await longPostArticle.getByRole('button', { name: 'Show less' }).click();
		await expect(longPostArticle.getByRole('button', { name: 'Show more' })).toBeVisible();
		await expect
			.poll(async () => longPostBody.evaluate((element) => element.clientHeight))
			.toBeLessThanOrEqual(192);
		await expect(postArticle.getByRole('button', { name: 'Post menu' })).toBeVisible();
		await expect(postArticle.getByRole('button', { name: 'Reply' })).toHaveCount(0);
		await expect(postArticle.getByRole('button', { name: 'Repost' })).toHaveCount(0);
		await expect(postArticle.getByRole('button', { name: 'Like' })).toHaveCount(0);
		await expect(postArticle.getByRole('button', { name: 'Share' })).toHaveCount(0);
		await expectStoredCustomTimelineColumn(page, undefined, {
			type: 'custom',
			urls: defaultRelays
		});
		await expectStoredColumnIdsAreOpaque(page);
		await expect
			.poll(async () => fakeRelayConnectionCounts(page, expectedProfileRelayUrls))
			.toEqual(expectedProfileRelayConnections);
		await expect
			.poll(async () =>
				page.evaluate(
					() =>
						window.__nostterFakeRelayProfileRequests?.[
							'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
						] ?? 0
				)
			)
			.toBe(expectedProfileRelayRequestCount);

		await columnOptionsButton(customColumn).click();

		const savedFilters = [{ kinds: [ShortTextNote] }, { kinds: [Repost] }, { kinds: [Reaction] }];
		const filterDraft = savedFilters.map((filter, index) => ({ ...filter, limit: index + 1 }));
		const initialRelaySelection = {
			type: 'custom',
			urls: ['wss://relay.damus.io/', 'wss://relay.example.com/']
		};
		const savedRelaySelection = {
			type: 'custom',
			urls: ['wss://nos.lol/', 'wss://relay.example.net/']
		};
		const editedFiltersInput = customColumn.getByLabel('REQ filters');
		const editedCustomRelaysInput = customColumn.getByLabel('Custom relays');
		const filterSaveButton = customColumn.getByRole('button', { name: 'Save' });
		await expect(editedFiltersInput).toHaveValue(
			JSON.stringify([{ kinds: [ShortTextNote] }], null, 2)
		);
		await customColumn.getByRole('button', { name: /kind:pubkey:identifier/ }).click();
		await expect(page.getByText(/kind:pubkey:identifier/)).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByText(/kind:pubkey:identifier/)).toHaveCount(0);
		await expect(customColumn.getByRole('radio', { name: 'Custom', exact: true })).toBeChecked();
		await expect(customColumn.getByLabel('wss://relay.damus.io/')).toBeChecked();
		await expect(customColumn.getByLabel('wss://nos.lol/')).toBeChecked();
		await expect(editedCustomRelaysInput).toHaveValue('');

		await customColumn.getByLabel('wss://relay.damus.io/').setChecked(false);
		await customColumn.getByLabel('wss://nos.lol/').setChecked(false);
		await expect(filterSaveButton).toBeDisabled();

		await customColumn.getByLabel('wss://relay.damus.io/').setChecked(true);
		await editedCustomRelaysInput.fill('wss://relay.example.com');
		await expect(filterSaveButton).toBeEnabled();
		await filterSaveButton.click();
		await expect(editedFiltersInput).toBeHidden();
		await expect(customColumn.getByText('Hello from a custom Nostr timeline')).toBeVisible();
		await expectStoredCustomTimelineColumn(
			page,
			[{ kinds: [ShortTextNote] }],
			initialRelaySelection
		);

		await columnOptionsButton(customColumn).click();
		await expect(customColumn.getByLabel('wss://relay.damus.io/')).toBeChecked();
		await expect(customColumn.getByLabel('wss://nos.lol/')).not.toBeChecked();
		await expect(editedCustomRelaysInput).toHaveValue('wss://relay.example.com/');

		await editedFiltersInput.fill(JSON.stringify({ kinds: [ShortTextNote] }));
		await expect(filterSaveButton).toBeDisabled();
		await expect(customColumn.getByText('Hello from a custom Nostr timeline')).toBeVisible();
		await expectStoredCustomTimelineColumn(
			page,
			[{ kinds: [ShortTextNote] }],
			initialRelaySelection
		);

		await editedFiltersInput.fill(JSON.stringify(filterDraft, null, 2));
		await editedCustomRelaysInput.fill('https://relay.example.net');
		await expect(filterSaveButton).toBeDisabled();
		await expect(customColumn.getByText('Hello from a custom Nostr timeline')).toBeVisible();
		await expectStoredCustomTimelineColumn(
			page,
			[{ kinds: [ShortTextNote] }],
			initialRelaySelection
		);

		await editedFiltersInput.fill(JSON.stringify(filterDraft, null, 2));
		await customColumn.getByLabel('wss://relay.damus.io/').setChecked(false);
		await customColumn.getByLabel('wss://nos.lol/').setChecked(true);
		await editedCustomRelaysInput.fill('wss://relay.example.net');
		await expect(filterSaveButton).toBeEnabled();
		await expectStoredCustomTimelineColumn(
			page,
			[{ kinds: [ShortTextNote] }],
			initialRelaySelection
		);

		await filterSaveButton.click();
		await expect(editedFiltersInput).toBeHidden();
		await expect(
			customColumn.getByText('Hello from a custom Nostr timeline').first()
		).toBeVisible();
		await expect(customColumn.getByText('Alice Relay reposted')).toHaveCount(2);
		await expect(customColumn.getByText('Alice Relay liked')).toBeVisible();
		await expect(customColumn.getByText('Repost from a custom Nostr timeline')).toHaveCount(0);
		await expectStoredCustomTimelineColumn(page, savedFilters, savedRelaySelection);

		await columnOptionsButton(customColumn).click();
		await customColumn.getByLabel('wss://relay.damus.io/').setChecked(true);
		await customColumn.getByLabel('wss://nos.lol/').setChecked(true);
		await editedCustomRelaysInput.fill('');
		await expect(filterSaveButton).toBeEnabled();
		await filterSaveButton.click();
		await expect(editedFiltersInput).toBeHidden();
		await expectStoredCustomTimelineColumn(page, savedFilters, {
			type: 'custom',
			urls: expect.arrayContaining([...defaultRelays])
		});

		await page.reload();
		await expectColumnOrder(columns, [...columnNames, 'Custom timeline']);
		await columnOptionsButton(columns.first()).click();
		await expect(columns.first().getByLabel('REQ filters')).toHaveValue(
			JSON.stringify(savedFilters, null, 2)
		);
		await expect(columns.first().getByRole('radio', { name: 'Custom', exact: true })).toBeChecked();
		await expect(columns.first().getByLabel('Custom relays')).toHaveValue('');
		await expect(
			columns.first().getByText('Hello from a custom Nostr timeline').first()
		).toBeVisible();

		await page.getByRole('button', { name: 'Add column' }).first().click();
		await selectColumnType(page, 'custom_timeline');
		await page
			.getByRole('dialog', { name: 'Add column' })
			.getByRole('button', { name: 'Save' })
			.click();
		await expectColumnOrder(columns, [...columnNames, 'Custom timeline', 'Custom timeline']);
		await expect
			.poll(async () => fakeRelayConnectionCounts(page, expectedProfileRelayUrls))
			.toEqual(expectedProfileRelayConnections);
	});

	test('keeps existing quote DOM when another timeline receives a live event', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		await addCustomTimelineColumn(page);
		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [ShortTextNote], search: 'live-target' }]
		});

		const columns = deckColumns(page);
		const quote = columns
			.first()
			.locator('article')
			.filter({ hasText: 'NIP-21 references' })
			.getByTestId('nostr-quote')
			.filter({ hasText: 'Quoted short text note' })
			.first();
		await expect(quote).toBeVisible();
		await quote.evaluate((element) => {
			element.setAttribute('data-preserved-quote', 'true');
		});
		const quoteRequestCount = await page.evaluate(
			(eventId) => window.__nostterFakeRelayEventIdRequests?.[eventId] ?? 0,
			'1'.repeat(64)
		);

		await page.evaluate(
			({ search, event }) => window.__nostterFakeRelayEmitSearchEvent?.(search, event),
			{
				search: 'live-target',
				event: {
					id: '9'.repeat(64),
					pubkey: 'e'.repeat(64),
					created_at: Math.floor(Date.now() / 1000) + 1,
					kind: ShortTextNote,
					tags: [],
					content: 'Live event in second timeline',
					sig: '0'.repeat(128)
				}
			}
		);

		await expect(columns.nth(1).getByText('Live event in second timeline')).toBeVisible();
		await expect(quote).toHaveAttribute('data-preserved-quote', 'true');
		await expect
			.poll(() =>
				page.evaluate(
					(eventId) => window.__nostterFakeRelayEventIdRequests?.[eventId] ?? 0,
					'1'.repeat(64)
				)
			)
			.toBe(quoteRequestCount);
	});

	test('opens hashtag searches from post content without rendering tag badges', async ({
		page
	}) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		await addCustomTimelineColumn(page);
		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [ShortTextNote], search: 'thread-entry' }]
		});

		const columns = deckColumns(page);
		const sourceColumn = columns.first();
		const hashtag = sourceColumn.getByRole('button', { name: '#nostter', exact: true }).first();
		await expect(hashtag).toBeVisible();
		await expect(sourceColumn.getByText('#not-tagged', { exact: true }).first()).toBeVisible();
		await expect(
			sourceColumn.getByRole('button', { name: '#not-tagged', exact: true })
		).toHaveCount(0);
		await expect(sourceColumn.getByText('#tag-only', { exact: true })).toHaveCount(0);

		await hashtag.click();

		await expect(columns).toHaveCount(3);
		await expect(columns.nth(1)).toBeFocused();
		await expect
			.poll(async () =>
				(await readStoredColumns(page))?.map((column: { sourceKey?: string; query?: string }) => ({
					sourceKey: column.sourceKey,
					query: column.query
				}))
			)
			.toEqual([
				{ sourceKey: undefined, query: undefined },
				{ sourceKey: 'timeline_search', query: '#nostter' },
				{ sourceKey: undefined, query: undefined }
			]);

		await hashtag.click();
		await expect(columns).toHaveCount(3);
		await expect(columns.nth(1)).toBeFocused();
	});

	test('allows loopback relays and requests their NIP-11 information', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		const localRelay = 'ws://localhost:4869/';
		const relayHelp = /JSON string array/;

		await page.getByRole('button', { name: 'Add column' }).first().click();
		await selectColumnType(page, 'custom_timeline');
		await page
			.getByRole('dialog', { name: 'Add column' })
			.getByText('Custom', { exact: true })
			.click();
		await page.getByRole('button', { name: relayHelp }).click();
		await expect(page.getByText(relayHelp)).toBeVisible();
		await page.keyboard.press('Escape');
		await page
			.getByLabel('Custom relays')
			.fill(JSON.stringify(['wss://relay.example', localRelay], null, 2));
		await page
			.getByRole('dialog', { name: 'Add column' })
			.getByRole('button', { name: 'Save' })
			.click();

		await expect
			.poll(() =>
				page.evaluate(
					(url) => window.__nostterFakeRelayNip11Requests?.includes(url) ?? false,
					'http://localhost:4869/'
				)
			)
			.toBe(true);
		await expectStoredCustomTimelineColumn(page, undefined, {
			type: 'custom',
			urls: [...defaultRelays, 'wss://relay.example/', localRelay]
		});

		await page.reload();
		const customColumn = deckColumns(page).first();
		await columnOptionsButton(customColumn).click();
		await customColumn.getByRole('button', { name: relayHelp }).click();
		await expect(page.getByText(relayHelp)).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(customColumn.getByLabel('Custom relays')).toHaveValue(
			`wss://relay.example/\n${localRelay}`
		);
	});

	test('continues loading timelines when NIP-11 requests fail', async ({ page }) => {
		await installFakeNostrRelay(page, { failNip11: true });
		await openDeck(page);

		await addCustomTimelineColumn(page);

		await expect(
			deckColumns(page).first().getByText('Hello from a custom Nostr timeline')
		).toBeVisible();
	});

	test('batches profile requests for timeline event authors', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		const columns = deckColumns(page);
		const profileAuthorsKey = [textEventPubkey, staleContactPubkey].sort().join(',');

		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [ShortTextNote], authors: [textEventPubkey, staleContactPubkey] }]
		});

		await expect(columns.first().getByText('Hello from a custom Nostr timeline')).toBeVisible();
		await expect(columns.first().getByText('Hello from a stale contact list')).toBeVisible();
		await expect
			.poll(async () =>
				page.evaluate(
					(key) => window.__nostterFakeRelayProfileAuthorRequests?.[key] ?? 0,
					profileAuthorsKey
				)
			)
			.toBe(expectedProfileRelayRequestCount);
	});

	test('shows NIP-18 reposts from custom timelines', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		const columns = deckColumns(page);

		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [Repost] }]
		});

		const customColumn = columns.first();
		await expect(customColumn.getByText('Alice Relay reposted')).toHaveCount(2);
		await expect(customColumn.getByText('Hello from a custom Nostr timeline')).toHaveCount(2);
		await expect(customColumn.getByText('Repost from a custom Nostr timeline')).toHaveCount(0);
		await expect
			.poll(async () =>
				page.evaluate(
					() => window.__nostterFakeRelayEventIdRequests?.['event-custom-timeline-1'] ?? 0
				)
			)
			.toBeGreaterThan(0);
	});

	test('shows and copies raw event JSON from post menus', async ({ page, context }) => {
		await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
			origin: 'http://localhost:4173'
		});
		await installFakeNostrRelay(page);
		await openDeck(page);
		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [ShortTextNote] }]
		});

		const article = deckColumns(page)
			.first()
			.locator('article')
			.filter({ hasText: 'Hello from a custom Nostr timeline' })
			.first();
		await article.getByRole('button', { name: 'Post menu' }).click();
		await page.getByRole('button', { name: 'View event JSON' }).click();

		const dialog = page.getByRole('dialog', { name: 'Event JSON' });
		await expect(dialog).toBeVisible();
		await expect(dialog.getByTestId('event-json')).toContainText('"id": "event-custom-timeline-1"');
		await expect(dialog.getByTestId('event-json')).toContainText(
			'"content": "Hello from a custom Nostr timeline'
		);
		await dialog.getByRole('button', { name: 'Copy JSON' }).click();
		await expect(dialog.getByRole('button', { name: 'Copied' })).toBeVisible();
		await expect
			.poll(() => page.evaluate(() => navigator.clipboard.readText()))
			.toContain('"sig": "0000000000000000000000000000000000000000000000000000000000000000');
		await dialog.getByRole('button', { name: 'Close' }).click();
		await expect(dialog).toHaveCount(0);
	});

	test('keeps the event JSON dialog inside a narrow viewport', async ({ page }) => {
		await page.setViewportSize({ width: 360, height: 720 });
		await installFakeNostrRelay(page);
		await openDeck(page);
		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [ShortTextNote] }]
		});

		const article = deckColumns(page)
			.first()
			.locator('article')
			.filter({ hasText: 'Hello from a custom Nostr timeline' })
			.first();
		await article.getByRole('button', { name: 'Post menu' }).click();
		await page.getByRole('button', { name: 'View event JSON' }).click();

		const dialog = page.getByRole('dialog', { name: 'Event JSON' });
		await expect
			.poll(() =>
				dialog.evaluate((element) => {
					const rect = element.getBoundingClientRect();
					return {
						left: Math.round(rect.left),
						right: Math.round(window.innerWidth - rect.right),
						width: Math.round(rect.width)
					};
				})
			)
			.toEqual({ left: 16, right: 16, width: 328 });
		await expect
			.poll(() =>
				dialog
					.getByTestId('event-json')
					.evaluate((element) => element.scrollWidth <= element.clientWidth)
			)
			.toBe(true);
	});

	test('switches between source and referenced event JSON', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [Repost] }]
		});

		const repostArticle = deckColumns(page)
			.first()
			.locator('article')
			.filter({ hasText: 'Alice Relay reposted' })
			.first();
		await repostArticle.getByRole('button', { name: 'Post menu' }).click();
		await page.getByRole('button', { name: 'View event JSON' }).click();

		const dialog = page.getByRole('dialog', { name: 'Event JSON' });
		await expect(dialog.getByRole('tab', { name: 'Source event' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		await expect(dialog.getByTestId('event-json')).toContainText('"kind": 6');
		await dialog.getByRole('tab', { name: 'Referenced event' }).click();
		await expect(dialog.getByTestId('event-json')).toContainText('"id": "event-custom-timeline-1"');
	});

	test('shows raw JSON and copies nevent for a loaded quote event', async ({ page, context }) => {
		const pageErrors: string[] = [];
		page.on('pageerror', (error) => pageErrors.push(error.message));
		await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
			origin: 'http://localhost:4173'
		});
		await installFakeNostrRelay(page);
		await openDeck(page);
		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [ShortTextNote] }]
		});

		const quote = deckColumns(page)
			.first()
			.getByTestId('nostr-quote')
			.filter({ hasText: 'Quoted short text note' })
			.first();
		await quote.locator('..').getByRole('button', { name: 'Post menu' }).click();
		await page.getByRole('button', { name: 'View event JSON' }).click();

		const dialog = page.getByRole('dialog', { name: 'Event JSON' });
		await expect(dialog.getByTestId('event-json')).toContainText(`"id": "${'1'.repeat(64)}"`);
		await expect(dialog.getByRole('tab')).toHaveCount(0);
		await expect(dialog.getByRole('button', { name: 'Copy nevent' })).toBeVisible();
		await expect(dialog.getByRole('button', { name: 'Copy naddr' })).toHaveCount(0);
		await dialog.getByRole('button', { name: 'Copy nevent' }).click();
		await expect(dialog.getByRole('button', { name: 'Copied' })).toBeVisible();
		const pointer = await page.evaluate(() => navigator.clipboard.readText());
		expect(pointer).toMatch(/^nevent1/);
		expect(decode(pointer)).toEqual({
			type: 'nevent',
			data: {
				id: '1'.repeat(64),
				relays: [],
				author: textEventPubkey,
				kind: ShortTextNote
			}
		});

		await page.getByRole('button', { name: 'Single column layout' }).dispatchEvent('click');
		await expect(deckColumns(page)).toHaveCount(1);
		expect(pageErrors).toEqual([]);
	});

	test('opens a loaded quote thread and keeps unsupported quotes as external links', async ({
		page
	}) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [ShortTextNote] }]
		});

		const sourceColumn = deckColumns(page).first();
		const referencesArticle = sourceColumn
			.locator('article')
			.filter({ hasText: 'NIP-21 references' });
		const quote = referencesArticle
			.getByTestId('nostr-quote')
			.filter({ hasText: 'Quoted short text note' })
			.first();

		await expect(quote).toHaveRole('button');
		await expect(quote).toHaveAccessibleName('Open thread');
		await quote.click();

		const threadColumn = page.getByTestId('thread-column');
		await expect(threadColumn).toBeVisible();
		await expect(threadColumn.getByText('Quoted short text note')).toBeVisible();
		await expect(sourceColumn.locator('xpath=following-sibling::*[1]')).toHaveAttribute(
			'data-testid',
			'thread-column'
		);

		await quote.click();
		await expect(threadColumn).toHaveCount(0);

		const channelQuote = referencesArticle
			.getByTestId('nostr-quote')
			.filter({ hasText: 'Quoted channel message' });
		await expect(channelQuote).toHaveRole('link');
		await expect(channelQuote).toHaveAttribute('target', '_blank');

		const unavailableQuote = referencesArticle
			.getByTestId('nostr-quote')
			.filter({ hasText: 'nostr:nevent1qqsrx' });
		await expect(unavailableQuote).toHaveRole('link');
		await expect(unavailableQuote).toHaveAttribute('target', '_blank');
	});

	test('copies addressable events as naddr', async ({ page, context }) => {
		await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
			origin: 'http://localhost:4173'
		});
		await installFakeNostrRelay(page);
		await openDeck(page);
		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [30000] }]
		});

		const article = deckColumns(page)
			.first()
			.locator('article')
			.filter({ hasText: 'Addressable timeline event' });
		await article.getByRole('button', { name: 'Post menu' }).click();
		await page.getByRole('button', { name: 'View event JSON' }).click();

		const dialog = page.getByRole('dialog', { name: 'Event JSON' });
		await expect(dialog.getByRole('button', { name: 'Copy naddr' })).toBeVisible();
		await expect(dialog.getByRole('button', { name: 'Copy nevent' })).toHaveCount(0);
		await dialog.getByRole('button', { name: 'Copy naddr' }).click();
		const pointer = await page.evaluate(() => navigator.clipboard.readText());
		expect(pointer).toMatch(/^naddr1/);
		expect(decode(pointer)).toEqual({
			type: 'naddr',
			data: {
				identifier: 'favorites',
				pubkey: 'd'.repeat(64),
				kind: 30000,
				relays: []
			}
		});
	});

	test('shares addressable posts from the post menu with the Web Share API', async ({ page }) => {
		await page.addInitScript(() => {
			const shareTarget = window as Window & { __nostterSharedData?: ShareData[] };
			shareTarget.__nostterSharedData = [];
			Object.defineProperty(window.navigator, 'share', {
				configurable: true,
				value: async (data: ShareData) => {
					shareTarget.__nostterSharedData?.push(data);
				}
			});
		});
		await installFakeNostrRelay(page);
		await openDeck(page);
		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [30000] }]
		});

		const article = deckColumns(page)
			.first()
			.locator('article')
			.filter({ hasText: 'Addressable timeline event' });
		await expect(article.getByRole('button', { name: 'Share' })).toHaveCount(0);
		await article.getByRole('button', { name: 'Post menu' }).click();
		await page.getByRole('button', { name: 'Share' }).click();

		const sharedData = await page.evaluate(
			() => (window as Window & { __nostterSharedData?: ShareData[] }).__nostterSharedData ?? []
		);
		expect(sharedData).toHaveLength(1);
		expect(sharedData[0].url).toMatch(/^https:\/\/nostter\.app\/naddr/);
		expect(decode(sharedData[0].url!.replace('https://nostter.app/', ''))).toEqual({
			type: 'naddr',
			data: {
				identifier: 'favorites',
				pubkey: 'd'.repeat(64),
				kind: 30000,
				relays: []
			}
		});
	});

	test('copies share URLs from the post menu when Web Share API is unavailable', async ({
		page,
		context
	}) => {
		await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
			origin: 'http://localhost:4173'
		});
		await page.addInitScript(() => {
			Object.defineProperty(window.navigator, 'share', {
				configurable: true,
				value: undefined
			});
		});
		await installFakeNostrRelay(page);
		await openDeck(page);
		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [30000] }]
		});

		const article = deckColumns(page)
			.first()
			.locator('article')
			.filter({ hasText: 'Addressable timeline event' });
		await article.getByRole('button', { name: 'Post menu' }).click();
		await page.getByRole('button', { name: 'Share' }).click();

		const shareUrl = await page.evaluate(() => navigator.clipboard.readText());
		expect(shareUrl).toMatch(/^https:\/\/nostter\.app\/naddr/);
		expect(decode(shareUrl.replace('https://nostter.app/', ''))).toEqual({
			type: 'naddr',
			data: {
				identifier: 'favorites',
				pubkey: 'd'.repeat(64),
				kind: 30000,
				relays: []
			}
		});
	});

	test('hides and reveals NIP-36 content across timeline, profile, thread, and quotes', async ({
		page
	}) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [ShortTextNote], search: 'sensitive' }]
		});

		const sensitiveColumn = deckColumns(page).first();
		const warning = sensitiveColumn.getByTestId('content-warning');
		await expect(warning).toContainText('Hidden content');
		await expect(warning).toContainText('Graphic imagery');
		await expect(sensitiveColumn.getByText('Sensitive timeline body')).toHaveCount(0);
		await expect(sensitiveColumn.getByText('#hidden-sensitive-tag')).toHaveCount(0);
		await expect
			.poll(() =>
				page.evaluate(() => window.__nostterFakeRelayEventIdRequests?.['6'.repeat(64)] ?? 0)
			)
			.toBe(0);

		await warning.getByRole('button', { name: 'Show content' }).click();
		await expect(
			sensitiveColumn.getByText('Sensitive timeline body', { exact: false })
		).toBeVisible();
		if ((await sensitiveColumn.getByRole('button', { name: 'Show more' }).count()) > 0) {
			await sensitiveColumn.getByRole('button', { name: 'Show more' }).click();
		}
		await expect(sensitiveColumn.getByText('#hidden-sensitive-tag')).toHaveCount(0);
		const quoteWarning = sensitiveColumn.getByTestId('content-warning-quote');
		await expect(quoteWarning).toContainText('Spoiler');
		await expect(sensitiveColumn.getByText('Sensitive quoted note')).toHaveCount(0);
		await quoteWarning.getByRole('button', { name: 'Show content' }).click();
		await expect(sensitiveColumn.getByText('Sensitive quoted note')).toBeVisible();

		await sensitiveColumn
			.getByRole('button', { name: /Open Alice Relay's profile/ })
			.first()
			.click();
		const profileColumn = page.getByTestId('profile-column');
		await expect(profileColumn.getByTestId('content-warning')).toBeVisible();
		await expect(profileColumn.getByText('Sensitive timeline body', { exact: false })).toHaveCount(
			0
		);

		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [ShortTextNote], search: 'thread-entry' }]
		});
		const threadSourceColumn = deckColumns(page).nth(2);
		await threadSourceColumn
			.getByText('Direct thread reply')
			.locator('xpath=ancestor::article')
			.getByRole('button', { name: 'Open thread' })
			.click();
		const threadColumn = page.getByTestId('thread-column');
		const threadWarning = threadColumn.getByTestId('content-warning');
		await expect(threadWarning).toBeVisible();
		await expect(threadColumn.getByText('Sensitive thread reply')).toHaveCount(0);
		await threadWarning.getByRole('button', { name: 'Show content' }).click();
		await expect(threadColumn.getByText('Sensitive thread reply')).toBeVisible();

		await page.reload();
		await expect(deckColumns(page).first().getByTestId('content-warning')).toBeVisible();
		await expect(
			deckColumns(page).first().getByText('Sensitive timeline body', { exact: false })
		).toHaveCount(0);
	});

	test('requires separate reveals for muted and NIP-36 content', async ({ page }) => {
		await page.addInitScript(
			({ key, pubkey }) => localStorage.setItem(key, JSON.stringify([pubkey])),
			{ key: mutedUsersStorageKey, pubkey: textEventPubkey }
		);
		await installFakeNostrRelay(page);
		await openDeck(page);
		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [Repost], search: 'sensitive-repost' }]
		});

		const column = deckColumns(page).first();
		await expect(column.getByTestId('muted-post').first()).toBeVisible();
		await expect(column.getByTestId('content-warning')).toHaveCount(0);
		for (let index = 0; index < 3; index += 1) {
			if ((await column.getByTestId('content-warning').count()) > 0) {
				break;
			}
			const nextMutedPost = column.getByTestId('muted-post').first();
			if ((await nextMutedPost.count()) === 0) {
				break;
			}
			await nextMutedPost.getByRole('button', { name: 'Show post' }).click();
		}
		await expect(column.getByTestId('content-warning')).toBeVisible();
		await expect(column.getByText('Sensitive timeline body', { exact: false })).toHaveCount(0);
	});

	test('mutes a user locally and restores posts from settings', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [ShortTextNote] }]
		});

		const customColumn = deckColumns(page).first();
		const aliceArticle = customColumn
			.getByText('Hello from a custom Nostr timeline', { exact: false })
			.first()
			.locator('xpath=ancestor::article');
		await aliceArticle.getByRole('button', { name: 'Post menu' }).click();
		await page.getByRole('button', { name: 'Mute Alice Relay' }).click();

		await expect(
			customColumn.getByText('Hello from a custom Nostr timeline', { exact: false })
		).toHaveCount(0);
		await expect
			.poll(() =>
				page.evaluate(
					({ key, pubkey }) => JSON.parse(localStorage.getItem(key) ?? '[]').includes(pubkey),
					{ key: mutedUsersStorageKey, pubkey: textEventPubkey }
				)
			)
			.toBe(true);

		await page.reload();
		await expect(
			customColumn.getByText('Hello from a custom Nostr timeline', { exact: false })
		).toHaveCount(0);

		await page.getByRole('button', { name: 'Settings' }).click();
		const mutedUsersToggle = page.getByRole('button', { name: 'Muted users (1)' });
		await expect(mutedUsersToggle).toHaveAttribute('aria-expanded', 'false');
		await expect(page.getByTestId('muted-users-content')).toHaveCount(0);
		await expect(page.getByRole('button', { name: 'Unmute Alice Relay' })).toHaveCount(0);
		await mutedUsersToggle.click();
		await expect(mutedUsersToggle).toHaveAttribute('aria-expanded', 'true');
		const unmuteButton = page.getByRole('button', { name: 'Unmute Alice Relay' });
		await expect(unmuteButton).toHaveAttribute('title', 'Unmute Alice Relay');
		await expect(unmuteButton).toHaveText('Unmute');
		await unmuteButton.click();

		await expect
			.poll(() =>
				page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]'), mutedUsersStorageKey)
			)
			.toEqual([]);
		await page.reload();
		await expect(
			customColumn.getByText('Hello from a custom Nostr timeline', { exact: false })
		).toBeVisible();
	});

	for (const viewport of [
		{ width: 1280, height: 720 },
		{ width: 360, height: 640 }
	]) {
		test(`fits muted users in settings at ${viewport.width}px`, async ({ page }) => {
			await page.setViewportSize(viewport);
			await page.addInitScript(
				({ key, pubkey }) => localStorage.setItem(key, JSON.stringify([pubkey])),
				{ key: mutedUsersStorageKey, pubkey: textEventPubkey }
			);
			await installFakeNostrRelay(page);
			await openDeck(page);
			await page.getByRole('button', { name: 'Settings' }).click();
			const settingsDialog = page.getByRole('dialog', { name: 'Settings' });
			await settingsDialog.getByRole('button', { name: 'Muted users (1)' }).click();
			await expect(
				settingsDialog.getByRole('button', { name: 'Unmute Alice Relay' })
			).toBeVisible();
			await expect
				.poll(() =>
					settingsDialog.evaluate((element) => element.scrollWidth <= element.clientWidth)
				)
				.toBe(true);
		});
	}

	test('reveals muted references and thread posts without unmuting the user', async ({ page }) => {
		await page.addInitScript(
			({ key, pubkey }) => localStorage.setItem(key, JSON.stringify([pubkey])),
			{ key: mutedUsersStorageKey, pubkey: textEventPubkey }
		);
		await installFakeNostrRelay(page);
		await openDeck(page);

		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [Repost] }]
		});
		const repostColumn = deckColumns(page).first();
		await expect(repostColumn.getByTestId('muted-post')).toHaveCount(2);
		await repostColumn
			.getByTestId('muted-post')
			.first()
			.getByRole('button', { name: 'Show post' })
			.click();
		await expect(
			repostColumn.getByText('Hello from a custom Nostr timeline', { exact: false })
		).toHaveCount(1);

		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [ShortTextNote] }]
		});
		const notesColumn = deckColumns(page).nth(1);
		const referencesArticle = notesColumn
			.locator('article')
			.filter({ hasText: 'NIP-21 references' });
		await expect(referencesArticle.getByTestId('muted-quote')).toHaveCount(2);
		await referencesArticle
			.getByTestId('muted-quote')
			.first()
			.getByRole('button', { name: 'Show quote' })
			.click();
		await expect(referencesArticle.getByText('Quoted short text note')).toHaveCount(1);

		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [ShortTextNote], search: 'thread-entry' }]
		});
		const threadSourceColumn = deckColumns(page).nth(2);
		await threadSourceColumn
			.getByText('Direct thread reply')
			.first()
			.locator('xpath=ancestor::article')
			.getByRole('button', { name: 'Open thread' })
			.click();

		const threadColumn = page.getByTestId('thread-column');
		await expect(threadColumn.getByTestId('muted-post')).toHaveCount(2);
		await expect(threadColumn.getByText('Direct thread reply')).toBeVisible();
		await expect(threadColumn.locator('[data-thread-depth="2"]')).toContainText('Muted post');
		await threadColumn
			.locator('[data-thread-depth="2"]')
			.getByRole('button', { name: 'Show post' })
			.click();
		await expect(threadColumn.getByText('Nested thread reply')).toBeVisible();

		await expect
			.poll(() =>
				page.evaluate(
					({ key, pubkey }) => JSON.parse(localStorage.getItem(key) ?? '[]').includes(pubkey),
					{ key: mutedUsersStorageKey, pubkey: textEventPubkey }
				)
			)
			.toBe(true);
	});

	test('opens a NIP-10 thread next to its source column', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [ShortTextNote], search: 'thread-entry' }]
		});

		const sourceColumn = deckColumns(page).first();
		const replyArticle = sourceColumn
			.getByText('Direct thread reply')
			.first()
			.locator('xpath=ancestor::article');
		await replyArticle.getByRole('button', { name: 'Open thread' }).click();

		const threadColumn = page.getByTestId('thread-column');
		await expect(threadColumn).toBeVisible();
		await expect(threadColumn.getByText('Direct thread reply')).toBeVisible();
		await expect(threadColumn.getByText('Nested thread reply')).toBeVisible();
		await expect(threadColumn.locator('[data-thread-depth="2"]')).toContainText(
			'Nested thread reply'
		);
		await expect(sourceColumn.locator('xpath=following-sibling::*[1]')).toHaveAttribute(
			'data-testid',
			'thread-column'
		);

		await replyArticle.getByRole('button', { name: 'Open thread' }).click();
		await expect(threadColumn).toHaveCount(0);
	});

	test('opens and toggles a profile next to its source column', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [ShortTextNote] }]
		});

		const sourceColumn = deckColumns(page).first();
		const article = sourceColumn
			.getByText('Hello from a custom Nostr timeline', { exact: false })
			.first()
			.locator('xpath=ancestor::article');
		const profileButtons = article.getByRole('button', { name: "Open Alice Relay's profile" });
		await expect(profileButtons).toHaveCount(2);
		await profileButtons.first().click();

		const profileColumn = page.getByTestId('profile-column');
		await expect(profileColumn).toBeVisible();
		await expect(sourceColumn.locator('xpath=following-sibling::*[1]')).toHaveAttribute(
			'data-testid',
			'profile-column'
		);
		await expect(profileColumn.getByRole('heading', { name: 'Alice Relay' })).toBeVisible();
		await expect(profileColumn.getByText('Alice profile from the relay')).toBeVisible();
		await expect(profileColumn.getByText('alice@example.com')).toBeVisible();
		await expect(
			profileColumn.getByRole('link', { name: 'https://example.com/alice' })
		).toHaveAttribute('href', 'https://example.com/alice');
		await expect(profileColumn.getByTestId('profile-npub')).toHaveText(npubEncode(textEventPubkey));
		await expect(profileColumn.getByRole('heading', { name: 'Posts' })).toBeVisible();
		await expect(
			profileColumn.getByText('Hello from a custom Nostr timeline', { exact: false })
		).toHaveCount(3);
		await expect(profileColumn.getByText('Alice Relay reposted')).toHaveCount(2);
		await expect(profileColumn.getByText('Nested thread reply')).toHaveCount(0);
		await expect(profileColumn.getByText('Alice Relay liked')).toHaveCount(0);

		await profileButtons.last().click();
		await expect(profileColumn).toHaveCount(0);
		await profileButtons.first().click();
		await expect(
			profileColumn.getByText('Hello from a custom Nostr timeline', { exact: false })
		).toHaveCount(3);
	});

	test('shows direct profile posts while preserving repost mute placeholders', async ({ page }) => {
		await page.addInitScript(
			({ key, pubkey }) => localStorage.setItem(key, JSON.stringify([pubkey])),
			{ key: mutedUsersStorageKey, pubkey: textEventPubkey }
		);
		await installFakeNostrRelay(page);
		await openDeck(page);
		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [Repost] }]
		});

		const sourceColumn = deckColumns(page).first();
		await sourceColumn
			.getByTestId('muted-post')
			.first()
			.getByRole('button', { name: 'Show post' })
			.click();
		const revealedRepost = sourceColumn.locator('article').first();
		await revealedRepost
			.getByRole('button', { name: "Open Alice Relay's profile" })
			.first()
			.click();

		const profileColumn = page.getByTestId('profile-column');
		await expect(
			profileColumn.getByText('Hello from a custom Nostr timeline', { exact: false })
		).toHaveCount(1);
		await expect(profileColumn.getByTestId('muted-post')).toHaveCount(2);
	});

	test('replaces the temporary profile column with a thread column', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [ShortTextNote], search: 'thread-entry' }]
		});

		const sourceColumn = deckColumns(page).first();
		const replyArticle = sourceColumn
			.getByText('Direct thread reply')
			.first()
			.locator('xpath=ancestor::article');
		await replyArticle
			.getByRole('button', { name: /Open .* profile/ })
			.first()
			.click();
		await expect(page.getByTestId('profile-column')).toBeVisible();

		await replyArticle.getByRole('button', { name: 'Open thread' }).click();
		await expect(page.getByTestId('profile-column')).toHaveCount(0);
		await expect(page.getByTestId('thread-column')).toBeVisible();
	});

	test('keeps reply actions separate from thread navigation', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page, { isLoggedIn: true });
		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [ShortTextNote], search: 'thread-entry' }]
		});

		const replyArticle = deckColumns(page)
			.first()
			.getByText('Direct thread reply')
			.first()
			.locator('xpath=ancestor::article');
		const replyButton = replyArticle.getByRole('button', { name: 'Reply' });
		await expect(replyButton).toBeVisible();
		await expect(replyButton).toBeEnabled();
		await replyButton.focus();
		await replyButton.press('Enter');
		await expect(page.getByRole('region', { name: 'Reply' })).toBeVisible();
		await expect(page.getByTestId('thread-column')).toHaveCount(0);
		await page.keyboard.press('Escape');
		await expect(page.getByRole('region', { name: 'Reply' })).toHaveCount(0);

		const threadButton = replyArticle.getByRole('button', { name: 'Open thread' });
		await threadButton.focus();
		await threadButton.press('Enter');
		await expect(page.getByTestId('thread-column')).toBeVisible();
		await threadButton.focus();
		await threadButton.press('Enter');
		await expect(page.getByTestId('thread-column')).toHaveCount(0);
	});

	test('navigates columns and posts with Vim keys and arrow keys', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [ShortTextNote] }]
		});
		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [ShortTextNote], search: 'edited' }]
		});

		const columns = deckColumns(page);
		await expect(columns).toHaveCount(2);
		await expect(columns.nth(0).locator('[data-deck-post]')).toHaveCount(3);
		await expect(columns.nth(1).locator('[data-deck-post]')).toHaveCount(1);

		await page.keyboard.press('h');
		let focusedPost = page.locator('[data-deck-post]:focus');
		const firstColumnFirstPostKey = await columns
			.nth(0)
			.locator('[data-deck-post]')
			.first()
			.getAttribute('data-post-key');
		expect(firstColumnFirstPostKey).toBeTruthy();
		await expect(focusedPost).toHaveCount(1);
		await expect(focusedPost).toHaveAttribute('data-post-key', firstColumnFirstPostKey!);
		await expect(columns.nth(0)).toHaveCSS('box-shadow', 'none');
		const selectedPostBackground = await focusedPost
			.locator(':scope > article')
			.evaluate((article) => getComputedStyle(article).backgroundColor);
		const unselectedPostBackground = await columns
			.nth(0)
			.locator('[data-deck-post]')
			.nth(1)
			.locator(':scope > article')
			.evaluate((article) => getComputedStyle(article).backgroundColor);
		expect(selectedPostBackground).not.toBe(unselectedPostBackground);
		await expect(focusedPost).toHaveCSS('box-shadow', 'none');

		await page.keyboard.press('j');
		focusedPost = page.locator('[data-deck-post]:focus');
		const rememberedPostKey = await focusedPost.getAttribute('data-post-key');
		const firstColumnSecondPostKey = await columns
			.nth(0)
			.locator('[data-deck-post]')
			.nth(1)
			.getAttribute('data-post-key');
		expect(rememberedPostKey).toBeTruthy();
		expect(firstColumnSecondPostKey).toBeTruthy();
		await expect(focusedPost).toHaveAttribute('data-post-key', firstColumnSecondPostKey!);

		await page.keyboard.press('ArrowRight');
		const secondColumnPostKey = await columns
			.nth(1)
			.locator('[data-deck-post]')
			.first()
			.getAttribute('data-post-key');
		expect(secondColumnPostKey).toBeTruthy();
		await expect(page.locator('[data-deck-post]:focus')).toHaveAttribute(
			'data-post-key',
			secondColumnPostKey!
		);

		await page.keyboard.press('ArrowLeft');
		await expect(page.locator('[data-deck-post]:focus')).toHaveAttribute(
			'data-post-key',
			rememberedPostKey!
		);

		await page.keyboard.press('k');
		await page.keyboard.press('k');
		await expect(page.locator('[data-deck-post]:focus')).toHaveAttribute(
			'data-post-key',
			firstColumnFirstPostKey!
		);
		await page.keyboard.press('ArrowUp');
		await expect(page.locator('[data-deck-post]:focus')).toHaveAttribute(
			'data-post-key',
			firstColumnFirstPostKey!
		);
	});

	test('opens post details with keyboard actions and restores the source post', async ({
		page
	}) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [ShortTextNote], search: 'thread-entry' }]
		});

		await expect(deckColumns(page).first().getByText('Direct thread reply')).toBeVisible();
		await page.keyboard.press('j');
		const sourcePost = page.locator('[data-deck-post]:focus');
		const sourcePostKey = await sourcePost.getAttribute('data-post-key');
		await expect(sourcePost).toContainText('Direct thread reply');

		await page.keyboard.press('Enter');
		await expect(page.getByTestId('thread-column')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('thread-column')).toHaveCount(0);
		await expect(page.locator('[data-deck-post]:focus')).toHaveAttribute(
			'data-post-key',
			sourcePostKey!
		);

		await page.keyboard.press('p');
		await expect(page.getByTestId('profile-column')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('profile-column')).toHaveCount(0);
		await expect(page.locator('[data-deck-post]:focus')).toHaveAttribute(
			'data-post-key',
			sourcePostKey!
		);

		await page.keyboard.press('Enter');
		await expect(page.getByTestId('thread-column')).toBeVisible();
		await page.getByRole('button', { name: 'Add column' }).first().click();
		await expect(page.getByRole('dialog', { name: 'Add column' })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('dialog', { name: 'Add column' })).toHaveCount(0);
		await expect(page.getByTestId('thread-column')).toBeVisible();
	});

	test('does not steal navigation keys from editable controls', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [ShortTextNote], search: 'thread-entry' }]
		});

		const column = deckColumns(page).first();
		await column.getByRole('button', { name: 'Column options' }).click();
		const titleInput = column.getByLabel('Column title');
		await titleInput.fill('Keyboard');
		await titleInput.press('p');
		await expect(titleInput).toHaveValue('Keyboardp');
		await titleInput.press('ArrowLeft');
		await expect(page.getByTestId('profile-column')).toHaveCount(0);
		await expect(titleInput).toBeFocused();

		await column
			.getByText('Direct thread reply')
			.locator('xpath=ancestor::article')
			.getByRole('button', { name: 'Open thread' })
			.click();
		await expect(page.getByTestId('thread-column')).toBeVisible();
		await titleInput.focus();
		await titleInput.press('Escape');
		await expect(page.getByTestId('thread-column')).toHaveCount(0);
	});

	test('shows keyboard shortcuts with Shift+/ and restores focus when closed', async ({ page }) => {
		await openDeck(page);

		const addColumnButton = page.getByRole('button', { name: 'Add column' }).first();
		await addColumnButton.focus();
		await pressKeyboardShortcuts(page);

		const shortcutsDialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
		await expect(shortcutsDialog).toBeVisible();
		await expect(shortcutsDialog.getByText('Previous column')).toBeVisible();
		await expect(shortcutsDialog.getByText('Next post')).toBeVisible();
		await expect(shortcutsDialog.getByText('Scroll to top')).toBeVisible();
		await expect(shortcutsDialog.getByText('Open thread')).toBeVisible();
		await expect(shortcutsDialog.getByText('Open profile')).toBeVisible();
		await expect(shortcutsDialog.getByText('Open composer')).toBeVisible();
		await expect(shortcutsDialog.getByText('Publish post')).toBeVisible();
		await expect(shortcutsDialog.getByText('Close details or composer')).toBeVisible();
		await expect(shortcutsDialog.locator('kbd')).toHaveText([
			'H',
			'←',
			'L',
			'→',
			'K',
			'↑',
			'J',
			'↓',
			'Home',
			'Enter',
			'P',
			'N',
			'Ctrl / ⌘',
			'Enter',
			'Esc',
			'?'
		]);

		await page.keyboard.press('Escape');
		await expect(shortcutsDialog).toHaveCount(0);
		await expect(addColumnButton).toBeFocused();

		await pressKeyboardShortcuts(page);
		await shortcutsDialog.getByRole('button', { name: 'Close' }).click();
		await expect(shortcutsDialog).toHaveCount(0);
		await expect(addColumnButton).toBeFocused();
	});

	test('does not open keyboard shortcuts from inputs or over another dialog', async ({ page }) => {
		await openDeck(page);

		await page.getByRole('button', { name: 'Add column' }).first().click();
		const addColumnDialog = page.getByRole('dialog', { name: 'Add column' });
		await selectColumnType(page, 'timeline_search');
		const searchInput = addColumnDialog.getByLabel('Search query');
		await searchInput.fill('nostter');
		await pressKeyboardShortcuts(page);
		await expect(searchInput).toHaveValue('nostter?');
		await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toHaveCount(0);

		await pressKeyboardShortcuts(page);
		await expect(addColumnDialog).toBeVisible();
		await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toHaveCount(0);
	});

	test('localizes the keyboard shortcuts dialog', async ({ page }) => {
		await openDeck(page);

		await page.getByRole('button', { name: 'Settings' }).click();
		await selectDropdownOption(page, page.getByLabel('Language'), 'JA');
		const settingsButton = sidebar(page).getByRole('button', { name: '設定', exact: true });
		await expect(settingsButton).toBeVisible();
		await settingsButton.click();
		const settingsDialog = page.getByRole('dialog', { name: '設定' });
		await expect(settingsDialog).toBeVisible();
		const closeSettingsButton = settingsDialog.getByRole('button', { name: '閉じる' });
		await expect(closeSettingsButton).toBeVisible();
		await closeSettingsButton.click();

		await pressKeyboardShortcuts(page);
		const shortcutsDialog = page.getByRole('dialog', { name: 'キーボードショートカット' });
		await expect(shortcutsDialog).toBeVisible();
		await expect(shortcutsDialog.getByText('前のカラム')).toBeVisible();
		await expect(shortcutsDialog.getByText('先頭へ戻る')).toBeVisible();
		await expect(shortcutsDialog.getByText('ショートカット一覧を表示')).toBeVisible();
		await expect(shortcutsDialog.getByText('投稿欄を開く')).toBeVisible();
		await expect(shortcutsDialog.getByText('詳細または投稿欄を閉じる')).toBeVisible();
	});

	test('keeps a bounded timeline window backed by IndexedDB and scrolls to the top', async ({
		page
	}) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		const columns = deckColumns(page);

		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [ShortTextNote], search: 'bulk' }]
		});

		const customColumn = columns.first();
		const timelineScroll = customColumn.getByTestId('timeline-scroll');
		const scrollToTopTitle = customColumn.getByRole('button', { name: 'Scroll to top' });
		const loadOlder = customColumn.getByRole('button', { name: 'Load older posts' });
		await expect(customColumn.locator('article')).toHaveCount(200);
		await expect(scrollToTopTitle).toBeVisible();
		await expect(loadOlder).toHaveCount(0);

		await timelineScroll.evaluate((element) => {
			element.scrollTop = element.scrollHeight;
			element.dispatchEvent(new Event('scroll'));
		});
		await expect(customColumn.getByText('Bulk event 249')).toBeVisible();
		await expect(loadOlder).toBeEnabled();
		await expect(customColumn.locator('article')).toHaveCount(200);
		await expect(customColumn.getByText('Bulk event 000')).toHaveCount(0);

		await scrollToTopTitle.click();
		await expect.poll(() => timelineScroll.evaluate((element) => element.scrollTop)).toBe(0);
		await expect(customColumn.getByText('Bulk event 000')).toBeVisible();
		await expect(customColumn.locator('article')).toHaveCount(200);

		await timelineScroll.evaluate((element) => {
			element.scrollTop = element.scrollHeight;
		});
		await customColumn.focus();
		await page.keyboard.press('Home');
		await expect.poll(() => timelineScroll.evaluate((element) => element.scrollTop)).toBe(0);
	});

	test('resolves custom timeline author addresses', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		const columns = deckColumns(page);
		const contactListAddress =
			'3:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb:';
		const emptyAddressableListAddress =
			'30000:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd:';
		const namedAddressableListAddress =
			'30000:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd:favorites';
		const savedFilters = [
			{ kinds: [ShortTextNote], authors: contactListAddress },
			{ kinds: [ShortTextNote], authors: emptyAddressableListAddress },
			{ kinds: [ShortTextNote], authors: namedAddressableListAddress }
		];

		await page.getByRole('button', { name: 'Add column' }).first().click();
		await selectColumnType(page, 'custom_timeline');

		const saveButton = page.getByRole('button', { name: 'Save' });
		const filtersInput = page.getByLabel('REQ filters');

		await filtersInput.fill(
			'[{"kinds":[1],"authors":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}]'
		);
		await expect(saveButton).toBeDisabled();

		await filtersInput.fill(JSON.stringify(savedFilters));
		await expect(saveButton).toBeEnabled();
		await saveButton.click();

		const customColumn = columns.first();
		await expectColumnOrder(columns, [...columnNames, 'Custom timeline']);
		await expect(customColumn.getByText('Hello from a custom Nostr timeline')).toBeVisible();
		await expect(customColumn.getByText('Hello from a stale contact list')).toHaveCount(0);
		await expect(customColumn.getByText('Alice Relay')).toBeVisible();
		await expect(customColumn.getByText('Old Alice Relay')).toHaveCount(0);
		await expectStoredCustomTimelineColumn(page, savedFilters);
		await expect
			.poll(async () =>
				page.evaluate(
					(address) => window.__nostterFakeRelayAddressRequests?.[address] ?? 0,
					contactListAddress
				)
			)
			.toBe(expectedProfileRelayRequestCount);
		await expect
			.poll(async () =>
				page.evaluate(
					(address) => window.__nostterFakeRelayAddressRequests?.[address] ?? 0,
					emptyAddressableListAddress
				)
			)
			.toBe(2);
		await expect
			.poll(async () =>
				page.evaluate(
					(address) => window.__nostterFakeRelayAddressRequests?.[address] ?? 0,
					namedAddressableListAddress
				)
			)
			.toBe(2);
	});

	test('changes and persists column widths', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		const columns = deckColumns(page);

		await addPresetColumn(page, 'timeline_search');
		await addWebsiteColumn(page, 'example.com');

		await expectColumnOrder(columns, ['Search: nostter', 'example.com']);
		await expectColumnWidth(columns.first(), standardColumnWidth);
		await expectColumnWidth(columns.nth(1), standardColumnWidth);

		await columnOptionsButton(columns.first()).click();
		const widthSelect = columns.first().getByLabel('Column width');
		await expect(widthSelect).toHaveText('Standard');
		await widthSelect.click();
		await expect(page.getByRole('option')).toHaveText(['Wide', 'Standard', 'Narrow']);

		await page.getByRole('option', { name: 'Wide', exact: true }).click();
		await expectColumnWidth(columns.first(), wideColumnWidth);
		await expectColumnWidth(columns.nth(1), standardColumnWidth);
		await expectStoredColumnConfigWidths(page, ['wide', 'standard']);

		await page.reload();
		await expectColumnOrder(columns, ['Search: nostter', 'example.com']);
		await expectColumnWidth(columns.first(), wideColumnWidth);
		await expectColumnWidth(columns.nth(1), standardColumnWidth);
		await columnOptionsButton(columns.first()).click();
		await expect(columns.first().getByLabel('Column width')).toHaveText('Wide');

		await selectDropdownOption(page, columns.first().getByLabel('Column width'), 'Narrow');
		await expectColumnWidth(columns.first(), narrowColumnWidth);
		await expectStoredColumnConfigWidths(page, ['narrow', 'standard']);
	});

	test('persists column changes across reloads', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		const columns = deckColumns(page);

		await addPresetColumn(page, 'timeline_search');
		await addWebsiteColumn(page, 'example.com');
		await expectColumnOrder(columns, ['Search: nostter', 'example.com']);
		await expectColumnWidth(columns.nth(1), standardColumnWidth);

		await columnOptionsButton(columns.nth(1)).click();
		await selectDropdownOption(page, columns.nth(1).getByLabel('Column width'), 'Wide');
		await columns.nth(1).getByRole('button', { name: 'Move column left' }).click();
		await expectColumnOrder(columns, ['example.com', 'Search: nostter']);
		await expectStoredColumnConfigWidths(page, ['wide', 'standard']);

		await page.reload();
		await expectColumnOrder(columns, ['example.com', 'Search: nostter']);
		await expectColumnWidth(columns.first(), wideColumnWidth);

		await columnOptionsButton(columns.first()).click();
		await columns.first().getByRole('button', { name: 'Delete column' }).click();
		await page.reload();
		await expectColumnOrder(columns, ['Search: nostter']);
	});

	test('collapses and expands the sidebar', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page);

		await addPresetColumn(page, 'timeline_search');
		await addWebsiteColumn(page, 'example.com');

		await expectSidebarWidth(page, sidebarExpandedWidth);
		await expect(
			sidebar(page).evaluate((element) => getComputedStyle(element).overflowX)
		).resolves.toBe('hidden');

		const collapseButton = page.getByRole('button', { name: 'Collapse sidebar' });
		await expect(collapseButton).toHaveAttribute('aria-pressed', 'false');
		const expandedIconCenterX = await iconCenterX(page, 'Collapse sidebar');

		await collapseButton.click();
		const expandButton = page.getByRole('button', { name: 'Expand sidebar' });
		await expect(expandButton).toHaveAttribute('aria-pressed', 'true');
		await expectSidebarWidth(page, sidebarCollapsedWidth);
		await expectStoredSidebarCollapsed(page, true);
		await expectSidebarIconsCentered(page, [
			...sidebarButtonNames,
			'Search: nostter',
			'example.com',
			'Expand sidebar'
		]);
		expect(
			Math.abs((await iconCenterX(page, 'Expand sidebar')) - expandedIconCenterX)
		).toBeLessThanOrEqual(sidebarCenterTolerance);

		await page.reload();
		await expect(page.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute(
			'aria-pressed',
			'true'
		);
		await expectSidebarWidth(page, sidebarCollapsedWidth);

		await expandButton.click();
		await expect(page.getByRole('button', { name: 'Collapse sidebar' })).toHaveAttribute(
			'aria-pressed',
			'false'
		);
		await expectSidebarWidth(page, sidebarExpandedWidth);
		await expectStoredSidebarCollapsed(page, false);

		await page.reload();
		await expect(page.getByRole('button', { name: 'Collapse sidebar' })).toHaveAttribute(
			'aria-pressed',
			'false'
		);
		await expectSidebarWidth(page, sidebarExpandedWidth);
	});

	test('keeps lower sidebar icons fixed while collapsing and expanding', async ({ page }) => {
		await openDeck(page, { isLoggedIn: true });

		const accountAvatar = sidebar(page).getByTestId('account-avatar');
		await expect
			.poll(async () => {
				const collapseBox = await sidebarButton(page, 'Collapse sidebar').boundingBox();
				const layoutBox = await sidebarButton(page, 'Single column layout').boundingBox();
				if (!collapseBox || !layoutBox) {
					return false;
				}
				return collapseBox.y < layoutBox.y;
			})
			.toBe(true);
		const expandedPositions = {
			account: await horizontalCenter(accountAvatar),
			settings: await horizontalCenter(sidebarButtonIcon(page, 'Settings')),
			collapse: await horizontalCenter(sidebarButtonIcon(page, 'Collapse sidebar'))
		};

		await page.getByRole('button', { name: 'Collapse sidebar' }).click();
		await expectSidebarWidth(page, sidebarCollapsedWidth);
		await expect
			.poll(async () => {
				const expandBox = await sidebarButton(page, 'Expand sidebar').boundingBox();
				const layoutBox = await sidebarButton(page, 'Single column layout').boundingBox();
				if (!expandBox || !layoutBox) {
					return false;
				}
				return expandBox.y < layoutBox.y;
			})
			.toBe(true);

		const collapsedPositions = {
			account: await horizontalCenter(accountAvatar),
			settings: await horizontalCenter(sidebarButtonIcon(page, 'Settings')),
			collapse: await horizontalCenter(sidebarButtonIcon(page, 'Expand sidebar'))
		};

		for (const icon of Object.keys(expandedPositions) as Array<keyof typeof expandedPositions>) {
			expect(
				Math.abs(collapsedPositions[icon] - expandedPositions[icon]),
				`${icon} icon`
			).toBeLessThanOrEqual(0.5);
		}
	});

	test('changes language from the settings dialog', async ({ page }) => {
		await openDeck(page);

		await expect(sidebar(page).getByText('Language')).toHaveCount(0);

		await page.getByRole('button', { name: 'Settings' }).click();
		await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
		await expect(page.getByLabel('Language')).toHaveText('EN');

		await selectDropdownOption(page, page.getByLabel('Language'), 'JA');
		await expect(sidebar(page).getByRole('button', { name: '設定', exact: true })).toBeVisible();
		const collapseSidebarButton = sidebar(page).getByRole('button', {
			name: 'サイドバーを折りたたむ'
		});
		await expect(collapseSidebarButton).toContainText('折りたたむ');
		await expect(collapseSidebarButton).not.toContainText('サイドバーを折りたたむ');

		await sidebar(page).getByRole('button', { name: '設定', exact: true }).click();
		await expect(page.getByRole('dialog', { name: '設定' })).toBeVisible();
		await expect(page.getByLabel('言語')).toHaveText('JA');

		await selectDropdownOption(page, page.getByLabel('言語'), 'EN');
		await expect(page.getByRole('button', { name: 'Settings' })).toBeVisible();

		await page.getByRole('button', { name: 'Settings' }).click();
		await page.getByRole('button', { name: 'Close' }).click();
		await expect(page.getByRole('dialog', { name: 'Settings' })).toBeHidden();
	});

	test('closes the settings dialog from the backdrop only', async ({ page }) => {
		await openDeck(page);

		await page.getByRole('button', { name: 'Settings' }).click();
		const settingsDialog = page.getByRole('dialog', { name: 'Settings' });
		await expect(settingsDialog).toBeVisible();

		await settingsDialog.click();
		await expect(settingsDialog).toBeVisible();

		await page.mouse.click(10, 10);
		await expect(settingsDialog).toHaveCount(0);
	});

	test('changes and persists the theme from user settings', async ({ page }) => {
		await openDeck(page);

		await page.getByRole('button', { name: 'Settings' }).click();
		await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
		await expect(page.getByText('General')).toBeVisible();
		await expect(page.getByText('Appearance')).toBeVisible();
		await expect(page.getByLabel('Theme')).toHaveText('System');
		await expect(page.getByLabel('Font size')).toHaveText('Standard');
		const lightSidebarBackground = await sidebar(page).evaluate(
			(element) => getComputedStyle(element).backgroundColor
		);

		await selectDropdownOption(page, page.getByLabel('Theme'), 'Dark');
		await expect(page.locator('html')).toHaveClass(/dark/);
		await expect(sidebar(page)).toHaveCSS('background-color', lightSidebarBackground);
		await expectStoredThemePreference(page, 'dark');
		await expectThemeNotStoredInUiState(page);
		await expect(page.locator('main')).toHaveCSS('color-scheme', 'dark');

		await page.reload();
		await expect(page.locator('html')).toHaveClass(/dark/);
		await page.getByRole('button', { name: 'Settings' }).click();
		await expect(page.getByLabel('Theme')).toHaveText('Dark');

		await selectDropdownOption(page, page.getByLabel('Theme'), 'Light');
		await expect(page.locator('html')).not.toHaveClass(/dark/);
		await expectStoredThemePreference(page, 'light');
		await expectThemeNotStoredInUiState(page);
	});

	test('changes and persists client information attachment', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page, { isLoggedIn: true });

		await page.getByRole('button', { name: 'Settings' }).click();
		const clientInformationToggle = page.getByLabel('Attach client information');
		await expect(clientInformationToggle).toBeChecked();
		await clientInformationToggle.uncheck();
		await expect
			.poll(() =>
				page.evaluate(() => {
					const settings = window.localStorage.getItem('nostter:user-settings');
					return settings ? JSON.parse(settings).includeClientTag : null;
				})
			)
			.toBe(false);
		await page
			.getByRole('dialog', { name: 'Settings' })
			.getByRole('button', { name: 'Close' })
			.click();

		await sidebar(page).getByRole('button', { name: 'Post' }).click();
		const composer = page.getByRole('region', { name: 'Post' });
		await composer.getByLabel('Post text').fill('Post without client information.');
		await composer.getByLabel('Post text').press('ControlOrMeta+Enter');
		await expect
			.poll(() =>
				page.evaluate(() =>
					(window.__nostterFakeRelayPublishedEvents ?? []).some(({ event }) => {
						const published = event as Record<string, unknown>;
						return (
							published.kind === 1 &&
							published.content === 'Post without client information.' &&
							JSON.stringify(published.tags) === '[]'
						);
					})
				)
			)
			.toBe(true);

		await page.reload();
		await page.getByRole('button', { name: 'Settings' }).click();
		await expect(page.getByLabel('Attach client information')).not.toBeChecked();
	});

	test('uses account-specific Like settings for the like button and published reaction', async ({
		page
	}) => {
		await installFakeNostrRelay(page);
		await page.addInitScript(
			({ key, pubkey }) => {
				window.localStorage.setItem(
					key,
					JSON.stringify({
						[pubkey]: { likeReaction: { type: 'unicode', emoji: '⭐️' } }
					})
				);
			},
			{ key: accountSettingsStorageKey, pubkey: textEventPubkey }
		);
		await openDeck(page, { isLoggedIn: true });
		await addCustomTimelineColumn(page);

		await page.getByRole('button', { name: 'Settings' }).click();
		const settingsDialog = page.getByRole('dialog', { name: 'Settings' });
		await expect(settingsDialog.getByText('Alice Relay')).toBeVisible();
		await expect(
			settingsDialog.getByText(`${accountNpub.slice(0, 12)}...${accountNpub.slice(-8)}`)
		).toBeVisible();
		await expect(settingsDialog.getByText('⭐️')).toBeVisible();
		await settingsDialog.getByRole('button', { name: 'Close' }).click();
		await expect(settingsDialog).toHaveCount(0);

		const postArticle = page.locator('article').filter({
			hasText: 'Hello from a custom Nostr timeline'
		});
		const likeButton = postArticle.getByRole('button', { name: 'Like' });
		await expect(likeButton.locator('[data-like-icon="star"]')).toBeVisible();
		await likeButton.dispatchEvent('click');

		await expect
			.poll(() =>
				page.evaluate(() =>
					(window.__nostterFakeRelayPublishedEvents ?? []).some(({ event }) => {
						const published = event as { kind?: unknown; content?: unknown };
						return published.kind === 7 && published.content === '⭐️';
					})
				)
			)
			.toBe(true);
	});

	test('does not expose the default Like content in settings', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page, { isLoggedIn: true });

		await page.getByRole('button', { name: 'Settings' }).click();
		const settingsDialog = page.getByRole('dialog', { name: 'Settings' });
		await expect(settingsDialog.getByText('Alice Relay')).toBeVisible();
		await expect(settingsDialog.getByText('Default', { exact: true })).toBeVisible();
		await expect(settingsDialog.getByText('Default (+)', { exact: true })).toHaveCount(0);
	});

	test('publishes custom emoji tags from account-specific Like settings', async ({ page }) => {
		const emojiUrl = 'https://emoji.example/blobcat.png';
		const emojiAddress = `30030:${textEventPubkey}:cats`;
		await installFakeNostrRelay(page);
		await page.addInitScript(
			({ key, pubkey, url, address }) => {
				window.localStorage.setItem(
					key,
					JSON.stringify({
						[pubkey]: {
							likeReaction: {
								type: 'custom',
								shortcode: 'blobcat',
								url,
								address
							}
						}
					})
				);
			},
			{
				key: accountSettingsStorageKey,
				pubkey: textEventPubkey,
				url: emojiUrl,
				address: emojiAddress
			}
		);
		await openDeck(page, { isLoggedIn: true });
		await addCustomTimelineColumn(page);

		const postArticle = page.locator('article').filter({
			hasText: 'Hello from a custom Nostr timeline'
		});
		const likeButton = postArticle.getByRole('button', { name: 'Like' });
		await expect(likeButton.locator('[data-like-icon="heart"]')).toBeVisible();
		await likeButton.dispatchEvent('click');

		await expect
			.poll(() =>
				page.evaluate(
					({ url, address }) =>
						(window.__nostterFakeRelayPublishedEvents ?? []).some(({ event }) => {
							const published = event as { kind?: unknown; content?: unknown; tags?: unknown };
							return (
								published.kind === 7 &&
								published.content === ':blobcat:' &&
								Array.isArray(published.tags) &&
								published.tags.some(
									(tag) =>
										Array.isArray(tag) &&
										tag[0] === 'emoji' &&
										tag[1] === 'blobcat' &&
										tag[2] === url &&
										tag[3] === address
								)
							);
						}),
					{ url: emojiUrl, address: emojiAddress }
				)
			)
			.toBe(true);
	});

	test('changes and persists the font size from user settings', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page);
		await addCustomTimelineColumn(page);

		const postBody = page.getByText('Hello from a custom Nostr timeline');
		const mediumFontSize = await fontSizePx(postBody);

		await page.getByRole('button', { name: 'Settings' }).click();
		const fontSizeSelect = page.getByLabel('Font size');
		const fontSizeLabel = page.getByText('Font size');
		const mediumSettingsFontSize = await fontSizePx(fontSizeLabel);

		await expect(fontSizeSelect).toHaveText('Standard');
		await fontSizeSelect.click();
		await expect(page.getByRole('option')).toHaveText(['Larger', 'Standard', 'Smaller']);

		await page.getByRole('option', { name: 'Smaller', exact: true }).click();
		await expectStoredFontSize(page, 'small');
		await expectFontSizeNotStoredInUiState(page);
		await expect.poll(() => fontSizePx(postBody)).toBeLessThan(mediumFontSize);
		await expect.poll(() => fontSizePx(fontSizeLabel)).toBeLessThan(mediumSettingsFontSize);

		await selectDropdownOption(page, fontSizeSelect, 'Larger');
		await expectStoredFontSize(page, 'large');
		await expect.poll(() => fontSizePx(postBody)).toBeGreaterThan(mediumFontSize);
		await expect.poll(() => fontSizePx(fontSizeLabel)).toBeGreaterThan(mediumSettingsFontSize);

		await page.reload();
		await page.getByRole('button', { name: 'Settings' }).click();
		await expect(page.getByLabel('Font size')).toHaveText('Larger');
		await expectStoredFontSize(page, 'large');
	});

	test('changes and persists the profile icon shape from user settings', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page, { isLoggedIn: true });
		await addCustomTimelineColumn(page);

		const postAvatar = page.getByTestId('post-avatar').first();
		const sidebarAvatar = sidebar(page).getByTestId('account-avatar').first();
		const postArticle = page.locator('article').first();
		await expect(postAvatar).toHaveClass(/rounded-full/);
		await expect(sidebarAvatar).toHaveClass(/rounded-full/);
		await expect(postArticle.getByRole('button', { name: 'Post menu' })).toBeVisible();
		await expect(postArticle.getByRole('button', { name: 'Reply' })).toBeEnabled();
		await expect(postArticle.getByRole('button', { name: 'Repost' })).toBeVisible();
		await expect(postArticle.getByRole('button', { name: 'Like' })).toBeVisible();
		await expect(postArticle.getByRole('button', { name: 'Share' })).toHaveCount(0);

		await page.getByRole('button', { name: 'Settings' }).click();
		const avatarShapeSelect = page.getByLabel('Profile icon');
		await expect(avatarShapeSelect).toHaveText('Circle');
		await avatarShapeSelect.click();
		await expect(page.getByRole('option')).toHaveText(['Circle', 'Square']);

		await page.getByRole('option', { name: 'Square', exact: true }).click();
		await expectStoredAvatarShape(page, 'square');
		await expectAvatarShapeNotStoredInUiState(page);
		await expect(postAvatar).toHaveClass(/rounded-md/);
		await expect(sidebarAvatar).toHaveClass(/rounded-md/);

		await page.getByRole('button', { name: 'Close' }).click();
		await sidebar(page).getByRole('button', { name: 'Post' }).click();
		await expect(
			page.getByRole('region', { name: 'Post' }).getByTestId('account-avatar')
		).toHaveClass(/rounded-md/);

		await page.reload();
		await expect(page.getByTestId('post-avatar').first()).toHaveClass(/rounded-md/);
		await page.getByRole('button', { name: 'Settings' }).click();
		await expect(page.getByLabel('Profile icon')).toHaveText('Square');
		await expectStoredAvatarShape(page, 'square');
	});

	test('hides logged-in-only compose controls while logged out', async ({ page }) => {
		await openDeck(page);

		await expectSidebarWidth(page, sidebarExpandedWidth);
		await expect(sidebar(page).getByRole('button', { name: 'Log in' })).toBeEnabled();
		await expect(sidebar(page).getByRole('button', { name: 'Post' })).toHaveCount(0);
		await expect(page.getByRole('region', { name: 'Post' })).toHaveCount(0);
		await page.getByRole('button', { name: 'Collapse sidebar' }).click();
		await expectSidebarWidth(page, sidebarCollapsedWidth);
		await expect(sidebar(page).getByRole('button', { name: 'Post' })).toHaveCount(0);
		await expect(page.getByRole('region', { name: 'Post' })).toHaveCount(0);
	});

	test('opens the account menu above the sidebar account control', async ({ page }) => {
		await openDeck(page, { isLoggedIn: true });

		await sidebar(page).getByRole('button', { name: 'Accounts' }).click();
		const accountMenu = page.getByTestId('account-menu');
		await expect(accountMenu).toBeVisible();
		await expect(accountMenu).toHaveAttribute('data-state', 'open');
		await expect(
			accountMenu.evaluate((element) => {
				const bounds = element.getBoundingClientRect();
				const style = getComputedStyle(element);
				const parentStyle = getComputedStyle(element.parentElement ?? element);
				return (
					style.visibility === 'visible' &&
					parentStyle.visibility === 'visible' &&
					bounds.top >= 0 &&
					bounds.right <= window.innerWidth &&
					bounds.bottom <= window.innerHeight
				);
			})
		).resolves.toBe(true);

		await page.keyboard.press('Escape');
		await expect(accountMenu).toBeHidden();
	});

	test('logs in through NIP-07 and removes the active account from the account menu', async ({
		page
	}) => {
		await page.addInitScript((clientAuthKind) => {
			Object.defineProperty(window, 'nostr', {
				configurable: true,
				value: {
					getPublicKey: async () =>
						'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
					signEvent: async (event: Record<string, unknown>) => ({
						...event,
						id: event.kind === clientAuthKind ? 'e'.repeat(64) : 'f'.repeat(64),
						pubkey: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
						sig: '0'.repeat(128)
					})
				}
			});
		}, ClientAuth);
		await openDeck(page);

		await sidebar(page).getByRole('button', { name: 'Log in' }).click();
		await page.getByTestId('account-menu').getByRole('button', { name: 'Add account' }).click();
		await page.getByRole('button', { name: 'NIP-07 extension' }).click();
		await expect(sidebar(page).getByRole('button', { name: 'Post' })).toBeVisible();
		await expect
			.poll(() => page.evaluate(() => window.localStorage.getItem('nostter:accounts')))
			.toContain('"method":"nip07"');

		await sidebar(page).getByRole('button', { name: 'Accounts' }).click();
		await page.getByTestId('account-menu').getByRole('button', { name: 'Remove npub' }).click();
		await page
			.getByRole('dialog', { name: 'Remove account?' })
			.getByRole('button', { name: 'Remove account' })
			.click();
		await expect(sidebar(page).getByRole('button', { name: 'Post' })).toHaveCount(0);
		await expect
			.poll(() => page.evaluate(() => window.localStorage.getItem('nostter:accounts')))
			.toContain('"accounts":[]');

		await page.reload();
		await expect(sidebar(page).getByRole('button', { name: 'Log in' })).toBeEnabled();
		await expect(sidebar(page).getByRole('button', { name: 'Post' })).toHaveCount(0);
	});

	test('opens the compose panel from the sidebar when logged in', async ({ page }) => {
		await openDeck(page, { isLoggedIn: true });

		await sidebar(page).getByRole('button', { name: 'Post' }).click();
		await expectSidebarWidth(page, sidebarExpandedWidth);
		const composer = page.getByRole('region', { name: 'Post' });
		await expect(composer).toBeVisible();
		await expectComposerNextToSidebar(page, composer);
		await expect(composer.getByTestId('account-avatar')).toBeVisible();
		await expect(composer.getByLabel('Post text')).toBeFocused();
		await expect(composer.getByLabel('Post text')).toHaveValue('');
		await expect(composer.getByText(/\/ 280/)).toHaveCount(0);
		await expect(composer.getByRole('button', { name: 'Post', exact: true })).toBeDisabled();
		await expect(composer.getByRole('button', { name: 'Close' }).locator('svg')).toBeVisible();

		await expect(composer.getByRole('button', { name: 'Add media' })).toBeVisible();
		await expect(composer.getByRole('button', { name: 'Add emoji' })).toBeVisible();
		await expect(composer.getByRole('button', { name: 'Post visibility' })).toHaveCount(0);

		await composer.getByLabel('Post text').fill('Drafting from the deck.');
		await expect(composer.getByRole('button', { name: 'Post', exact: true })).toBeEnabled();

		await composer.getByLabel('Post text').fill('x'.repeat(281));
		await expect(composer.getByRole('button', { name: 'Post', exact: true })).toBeEnabled();

		await composer.getByLabel('Post text').press('Escape');
		await expect(composer).toBeHidden();
		await expectSidebarWidth(page, sidebarExpandedWidth);

		await sidebar(page).getByRole('button', { name: 'Post' }).click();
		await expect(composer).toBeVisible();
		await expect(composer.getByLabel('Post text')).toBeFocused();
		await expect(composer.getByLabel('Post text')).toHaveValue('x'.repeat(281));
		await sidebar(page).getByRole('button', { name: 'Post' }).click();
		await expect(composer).toBeHidden();

		await page.getByRole('button', { name: 'Collapse sidebar' }).click();
		await expectSidebarWidth(page, sidebarCollapsedWidth);
		await sidebar(page).getByRole('button', { name: 'Post' }).click();
		await expectSidebarWidth(page, sidebarCollapsedWidth);
		await expect(composer).toBeVisible();
		await expectComposerNextToSidebar(page, composer);
		await sidebar(page).getByRole('button', { name: 'Post' }).click();
		await expect(composer).toBeHidden();
	});

	test('inserts and publishes Unicode and colliding custom emoji from the compose panel', async ({
		page
	}) => {
		await installFakeNostrRelay(page);
		await openDeck(page, { isLoggedIn: true });

		await sidebar(page).getByRole('button', { name: 'Post' }).click();
		const composer = page.getByRole('region', { name: 'Post' });
		const textarea = composer.getByLabel('Post text');
		const addEmoji = composer.getByRole('button', { name: 'Add emoji' });
		const picker = page.locator('[data-slot="popover-content"] emoji-picker');

		await textarea.fill('Hello world');
		await textarea.evaluate((element) => (element as HTMLTextAreaElement).setSelectionRange(6, 11));
		await addEmoji.click();
		await expect(picker).toBeVisible();
		await dispatchPickerEmoji(picker, { unicode: '😀', emoji: {} });
		await expect(textarea).toHaveValue('Hello 😀');
		await expect(textarea).toBeFocused();
		expect(
			await textarea.evaluate((element) => (element as HTMLTextAreaElement).selectionStart)
		).toBe(8);

		await textarea.press('End');
		await textarea.press('Space');
		await addEmoji.click();
		await expect(picker).toBeVisible();
		await waitForComposerCustomEmojis(picker);
		await dispatchPickerEmoji(picker, { emoji: { name: 'party' } });
		await expect(textarea).toHaveValue('Hello 😀 :party:');
		await textarea.press('Space');

		await addEmoji.click();
		await expect(picker).toBeVisible();
		await waitForComposerCustomEmojis(picker);
		await dispatchPickerEmoji(picker, { emoji: { name: 'party_2' } });
		await expect(textarea).toHaveValue('Hello 😀 :party: :party_2:');
		await composer.getByRole('button', { name: 'Post', exact: true }).click();
		await expect(composer).toBeHidden();

		await expect
			.poll(() =>
				page.evaluate(
					({ firstUrl, secondUrl, address, clientTag }) =>
						(window.__nostterFakeRelayPublishedEvents ?? []).some(({ event }) => {
							const published = event as Record<string, unknown>;
							return (
								published.kind === 1 &&
								published.content === 'Hello 😀 :party: :party_2:' &&
								JSON.stringify(published.tags) ===
									JSON.stringify([
										['emoji', 'party', firstUrl],
										['emoji', 'party_2', secondUrl, address],
										clientTag
									])
							);
						}),
					{
						firstUrl: composerEmojiUrl,
						secondUrl: composerEmojiSecondUrl,
						address: composerEmojiSetAddress,
						clientTag: nostterClientTag
					}
				)
			)
			.toBe(true);
	});

	test('matches the composer header height to deck columns', async ({ page }) => {
		await openDeck(page, { isLoggedIn: true });
		await addCustomTimelineColumn(page);
		await sidebar(page).getByRole('button', { name: 'Post' }).click();

		const composerHeader = page.getByRole('region', { name: 'Post' }).locator('header');
		const columnHeader = deckColumns(page).first().locator('header');
		await expect(composerHeader).toBeVisible();
		await expect(columnHeader).toBeVisible();

		const composerHeaderHeight = Math.round((await composerHeader.boundingBox())?.height ?? 0);
		const columnHeaderHeight = Math.round((await columnHeader.boundingBox())?.height ?? 0);
		expect(composerHeaderHeight).toBe(columnHeaderHeight);
	});

	test('opens and focuses the compose panel with N', async ({ page }) => {
		await openDeck(page, { isLoggedIn: true });
		await expect(sidebar(page).getByRole('button', { name: 'Post' })).toBeVisible();

		const composer = page.getByRole('region', { name: 'Post' });
		await page.keyboard.press('n');
		await expect(composer).toBeVisible();
		const composeText = composer.getByLabel('Post text');
		await expect(composeText).toBeFocused();

		await page.getByRole('button', { name: 'Add column' }).first().focus();
		await page.keyboard.press('n');
		await expect(composer).toBeVisible();
		await expect(composeText).toBeFocused();

		await composeText.press('n');
		await expect(composeText).toHaveValue('n');

		await page.getByRole('button', { name: 'Add column' }).first().focus();
		await page.keyboard.press('Escape');
		await expect(composer).toBeHidden();
		await page.keyboard.press('n');
		await expect(composeText).toHaveValue('n');
	});

	test('focuses the channel composer with N when a channel column is focused', async ({ page }) => {
		await openDeck(page, { isLoggedIn: true });
		await addPresetColumn(page, 'timeline_channel', {
			channelTarget: '4'.repeat(64)
		});

		const channelColumn = deckColumns(page).last();
		const channelInput = channelColumn.getByLabel('Channel message');
		await channelColumn.focus();
		await page.keyboard.press('n');
		await expect(channelInput).toBeFocused();
		await expect(page.getByRole('region', { name: 'Post' })).toHaveCount(0);

		await channelInput.press('n');
		await expect(channelInput).toHaveValue('n');
	});

	test('closes the focused composer before closing the focused detail column with Escape', async ({
		page
	}) => {
		await installFakeNostrRelay(page);
		await openDeck(page, { isLoggedIn: true });
		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [ShortTextNote], search: 'thread-entry' }]
		});
		await expect(deckColumns(page).first().getByText('Direct thread reply')).toBeVisible();

		await page.keyboard.press('j');
		await page.keyboard.press('Enter');
		const threadColumn = page.getByTestId('thread-column');
		await expect(threadColumn).toBeVisible();

		await sidebar(page).getByRole('button', { name: 'Post' }).click();
		const composer = page.getByRole('region', { name: 'Post' });
		await expect(composer).toBeVisible();
		await page.keyboard.press('n');
		await expect(composer.getByLabel('Post text')).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(composer).toBeHidden();
		await expect(threadColumn).toBeVisible();

		await threadColumn.focus();
		await page.keyboard.press('Escape');
		await expect(threadColumn).toHaveCount(0);
	});

	test('does not open the compose panel with N while logged out or over a dialog', async ({
		page
	}) => {
		await openDeck(page);

		await page.keyboard.press('n');
		await expect(page.getByRole('region', { name: 'Post' })).toHaveCount(0);

		await openDeck(page, { isLoggedIn: true });
		await page.getByRole('button', { name: 'Add column' }).first().click();
		await expect(page.getByRole('dialog', { name: 'Add column' })).toBeVisible();
		await page.keyboard.press('n');
		await expect(page.getByRole('region', { name: 'Post' })).toHaveCount(0);
	});

	test('publishes a signed short text note through the configured default relays', async ({
		page
	}) => {
		await installFakeNostrRelay(page);
		await openDeck(page, { isLoggedIn: true });

		await sidebar(page).getByRole('button', { name: 'Post' }).click();
		const composer = page.getByRole('region', { name: 'Post' });
		await composer.getByLabel('Post text').fill('Published from nostter deck.');
		await composer.getByLabel('Post text').press('ControlOrMeta+Enter');

		await expect(composer).toBeHidden();
		await expect
			.poll(() =>
				page.evaluate(
					(clientTag) =>
						(window.__nostterFakeRelayPublishedEvents ?? []).some(({ relay, event }) => {
							const published = event as Record<string, unknown>;
							return (
								new URL(relay).href === 'wss://relay.damus.io/' &&
								published.id === 'f'.repeat(64) &&
								published.pubkey === 'a'.repeat(64) &&
								published.kind === 1 &&
								JSON.stringify(published.tags) === JSON.stringify([clientTag]) &&
								published.content === 'Published from nostter deck.' &&
								published.sig === '0'.repeat(128)
							);
						}),
					nostterClientTag
				)
			)
			.toBe(true);
	});

	test('completes, restores, and publishes a profile mention from the main composer', async ({
		page
	}) => {
		await installFakeNostrRelay(page);
		await openDeck(page, { isLoggedIn: true });

		await sidebar(page).getByRole('button', { name: 'Post' }).click();
		let composer = page.getByRole('region', { name: 'Post' });
		let textarea = composer.getByLabel('Post text');
		await textarea.fill('Hello @Ali');
		const suggestions = composer.getByRole('listbox', { name: 'Mention suggestions' });
		await expect(suggestions.getByRole('option', { name: /Alice Relay/ })).toBeVisible();
		await textarea.dispatchEvent('compositionstart', { data: 'Ali' });
		await textarea.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true });
		await expect(textarea).toHaveValue('Hello @Ali');
		await textarea.dispatchEvent('compositionend', { data: 'Ali' });
		await expect(suggestions).toBeVisible();

		await textarea.press('Escape');
		await expect(suggestions).toBeHidden();
		await expect(composer).toBeVisible();
		await textarea.press('c');
		await textarea.press('Backspace');
		await expect(suggestions).toBeVisible();
		await textarea.press('ArrowDown');
		await textarea.press('Enter');
		await expect(textarea).toHaveValue('Hello @Alice Relay ');

		await composer.getByRole('button', { name: 'Close' }).click();
		await expect(composer).toBeHidden();
		await sidebar(page).getByRole('button', { name: 'Post' }).click();
		composer = page.getByRole('region', { name: 'Post' });
		textarea = composer.getByLabel('Post text');
		await expect(textarea).toHaveValue('Hello @Alice Relay ');
		await textarea.press('ControlOrMeta+Enter');
		await expect(composer).toBeHidden();

		await expect
			.poll(() =>
				page.evaluate(
					({ clientTag, canonicalMention, mentionedPubkey }) =>
						(window.__nostterFakeRelayPublishedEvents ?? []).some(({ event }) => {
							const published = event as Record<string, unknown>;
							return (
								published.kind === 1 &&
								JSON.stringify(published.tags) ===
									JSON.stringify([['p', mentionedPubkey], clientTag]) &&
								published.content === `Hello ${canonicalMention} `
							);
						}),
					{
						clientTag: nostterClientTag,
						canonicalMention: `nostr:${accountNpub}`,
						mentionedPubkey: textEventPubkey
					}
				)
			)
			.toBe(true);
	});

	test('uploads selected images to Blossom media when publishing a post', async ({ page }) => {
		const blossomUrl = `https://blossom.band/${'c'.repeat(64)}.webp`;
		let uploadRequests = 0;
		await page.route('https://blossom.band/media', async (route) => {
			uploadRequests += 1;
			const headers = route.request().headers();
			expect(headers.authorization).toMatch(/^Nostr /);
			expect(headers['content-type']).toBe('image/png');
			expect(headers['x-sha-256']).toMatch(/^[0-9a-f]{64}$/);
			await route.fulfill({
				status: 201,
				contentType: 'application/json',
				body: JSON.stringify({
					url: blossomUrl,
					sha256: 'c'.repeat(64),
					size: 128,
					type: 'image/webp',
					uploaded: 100
				})
			});
		});
		await installFakeNostrRelay(page);
		await openDeck(page, { isLoggedIn: true });

		await sidebar(page).getByRole('button', { name: 'Post' }).click();
		const composer = page.getByRole('region', { name: 'Post' });
		await composer.locator('input[type="file"]').setInputFiles({
			name: 'photo.png',
			mimeType: 'image/png',
			buffer: Buffer.from('fake image')
		});
		await expect(composer.getByTestId('compose-media-list').getByText('photo.png')).toBeVisible();
		expect(uploadRequests).toBe(0);

		await composer.getByLabel('Post text').fill('Post with image.');
		await composer.getByRole('button', { name: 'Post', exact: true }).click();

		await expect(composer).toBeHidden();
		expect(uploadRequests).toBe(1);
		await expect
			.poll(() =>
				page.evaluate(
					({ clientTag, blossomUrl }) =>
						(window.__nostterFakeRelayPublishedEvents ?? []).some(({ event }) => {
							const published = event as Record<string, unknown>;
							return (
								published.kind === 1 &&
								JSON.stringify(published.tags) === JSON.stringify([clientTag]) &&
								published.content === `Post with image.\n${blossomUrl}`
							);
						}),
					{ clientTag: nostterClientTag, blossomUrl }
				)
			)
			.toBe(true);
	});

	test('pastes images into the composer and uploads them when publishing a post', async ({
		page
	}) => {
		const blossomUrl = `https://blossom.band/${'d'.repeat(64)}.webp`;
		let uploadRequests = 0;
		await page.route('https://blossom.band/media', async (route) => {
			uploadRequests += 1;
			const headers = route.request().headers();
			expect(headers.authorization).toMatch(/^Nostr /);
			expect(headers['content-type']).toBe('image/png');
			expect(headers['x-sha-256']).toMatch(/^[0-9a-f]{64}$/);
			await route.fulfill({
				status: 201,
				contentType: 'application/json',
				body: JSON.stringify({
					url: blossomUrl,
					sha256: 'd'.repeat(64),
					size: 128,
					type: 'image/webp',
					uploaded: 100
				})
			});
		});
		await installFakeNostrRelay(page);
		await openDeck(page, { isLoggedIn: true });

		await sidebar(page).getByRole('button', { name: 'Post' }).click();
		const composer = page.getByRole('region', { name: 'Post' });
		const textarea = composer.getByLabel('Post text');
		await textarea.focus();
		const wasPasteCanceled = await textarea.evaluate(
			(element, bytes) => {
				const clipboardData = new DataTransfer();
				clipboardData.items.add(
					new File([new Uint8Array(bytes)], '', {
						type: 'image/png'
					})
				);
				const event = new ClipboardEvent('paste', {
					bubbles: true,
					cancelable: true,
					clipboardData
				});
				return !element.dispatchEvent(event);
			},
			Array.from(Buffer.from('pasted image'))
		);
		expect(wasPasteCanceled).toBe(true);
		await expect(
			composer.getByTestId('compose-media-list').getByText('pasted-image-1.png')
		).toBeVisible();
		expect(uploadRequests).toBe(0);

		await textarea.fill('Post with pasted image.');
		await composer.getByRole('button', { name: 'Post', exact: true }).click();

		await expect(composer).toBeHidden();
		expect(uploadRequests).toBe(1);
		await expect
			.poll(() =>
				page.evaluate(
					({ clientTag, blossomUrl }) =>
						(window.__nostterFakeRelayPublishedEvents ?? []).some(({ event }) => {
							const published = event as Record<string, unknown>;
							return (
								published.kind === 1 &&
								JSON.stringify(published.tags) === JSON.stringify([clientTag]) &&
								published.content === `Post with pasted image.\n${blossomUrl}`
							);
						}),
					{ clientTag: nostterClientTag, blossomUrl }
				)
			)
			.toBe(true);
	});

	test('publishes a NIP-10 reply from a post action', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page, { isLoggedIn: true });
		await addCustomTimelineColumn(page);

		const customColumn = deckColumns(page).last();
		const postArticle = customColumn
			.locator('article')
			.filter({ hasText: 'Hello from a custom Nostr timeline' })
			.first();
		await expect(postArticle).toBeVisible();
		await expect(
			postArticle.getByRole('button', { name: "Open Alice Relay's profile" }).first()
		).toBeVisible();

		await postArticle.hover();
		const replyButton = postArticle.getByRole('button', { name: 'Reply' });
		await expect(replyButton).toBeEnabled();
		await replyButton.click();

		const composer = page.getByRole('region', { name: 'Reply' });
		await expect(composer).toBeVisible();
		await expect(composer.getByText('Replying to Alice Relay')).toBeVisible();
		await composer.getByLabel('Reply text').fill('Reply from nostter deck.');
		await composer.getByLabel('Reply text').press('ControlOrMeta+Enter');
		await expect(composer).toBeHidden();

		await expect
			.poll(() =>
				page.evaluate(
					(clientTag) =>
						(window.__nostterFakeRelayPublishedEvents ?? []).some(({ event }) => {
							const published = event as Record<string, unknown>;
							return (
								published.id === 'f'.repeat(64) &&
								published.pubkey === 'a'.repeat(64) &&
								published.kind === 1 &&
								JSON.stringify(published.tags) ===
									JSON.stringify([
										['e', 'event-custom-timeline-1', '', 'root', 'a'.repeat(64)],
										['p', 'a'.repeat(64)],
										clientTag
									]) &&
								published.content === 'Reply from nostter deck.' &&
								published.sig === '0'.repeat(128)
							);
						}),
					nostterClientTag
				)
			)
			.toBe(true);
	});

	test('publishes a NIP-18 repost without relay hints or embedded content', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page, { isLoggedIn: true });
		await addCustomTimelineColumn(page);

		const customColumn = deckColumns(page).last();
		const postArticle = customColumn
			.locator('article')
			.filter({ hasText: 'Hello from a custom Nostr timeline' })
			.first();
		await expect(postArticle).toBeVisible();

		await postArticle.hover();
		const repostButton = postArticle.getByRole('button', { name: 'Repost' });
		await expect(repostButton).toBeEnabled();
		await repostButton.click();
		await page
			.locator('[data-slot="popover-content"]')
			.getByRole('button', { name: 'Repost' })
			.click();

		await expect
			.poll(() =>
				page.evaluate(
					(clientTag) =>
						(window.__nostterFakeRelayPublishedEvents ?? []).some(({ event }) => {
							const published = event as Record<string, unknown>;
							return (
								published.id === 'f'.repeat(64) &&
								published.pubkey === 'a'.repeat(64) &&
								published.kind === 6 &&
								JSON.stringify(published.tags) ===
									JSON.stringify([
										['e', 'event-custom-timeline-1'],
										['p', 'a'.repeat(64)],
										clientTag
									]) &&
								published.content === '' &&
								published.sig === '0'.repeat(128)
							);
						}),
					nostterClientTag
				)
			)
			.toBe(true);
		await expect(repostButton).toHaveAttribute('aria-pressed', 'true');
	});

	test('publishes a NIP-18 quote from the repost menu', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page, { isLoggedIn: true });
		await addCustomTimelineColumn(page, {
			filters: [{ kinds: [ShortTextNote], search: 'quote-source' }]
		});

		const customColumn = deckColumns(page).last();
		const postArticle = customColumn
			.locator('article')
			.filter({ hasText: 'Quoted short text note' });
		await expect(postArticle).toBeVisible();
		await expect(
			postArticle.getByRole('button', { name: "Open Alice Relay's profile" }).first()
		).toBeVisible();

		await postArticle.hover();
		await postArticle.getByRole('button', { name: 'Repost' }).click();
		await page
			.locator('[data-slot="popover-content"]')
			.getByRole('button', { name: 'Quote' })
			.click();

		const composer = page.getByRole('region', { name: 'Quote' });
		await expect(composer).toBeVisible();
		await expect(composer.getByText('Quoting Alice Relay')).toBeVisible();
		await composer.getByLabel('Quote text').fill('Quote from nostter deck.');
		await composer.getByLabel('Quote text').press('ControlOrMeta+Enter');
		await expect(composer).toBeHidden();

		await expect
			.poll(() =>
				page.evaluate(
					(clientTag) =>
						(window.__nostterFakeRelayPublishedEvents ?? []).some(({ event }) => {
							const published = event as Record<string, unknown>;
							if (
								published.id !== 'f'.repeat(64) ||
								published.pubkey !== 'a'.repeat(64) ||
								published.kind !== 1 ||
								JSON.stringify(published.tags) !==
									JSON.stringify([['q', '1'.repeat(64), '', 'a'.repeat(64)], clientTag]) ||
								typeof published.content !== 'string' ||
								!published.content.startsWith('Quote from nostter deck.\n\nnostr:nevent') ||
								published.sig !== '0'.repeat(128)
							) {
								return false;
							}

							const reference = published.content.split('\n\n').at(-1);
							return Boolean(reference?.startsWith('nostr:nevent'));
						}),
					nostterClientTag
				)
			)
			.toBe(true);
	});

	test('publishes an unlimited NIP-28 message from a channel column', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page, { isLoggedIn: true });

		const channelId = '4'.repeat(64);
		const channelRelay = 'wss://channel.example/';
		await addPresetColumn(page, 'timeline_channel', {
			channelTarget: neventEncode({
				id: channelId,
				kind: ChannelCreation,
				relays: [channelRelay]
			})
		});

		const channelColumn = deckColumns(page).last();
		const composer = channelColumn.getByTestId('channel-composer');
		const message = 'x'.repeat(281);
		await columnOptionsButton(channelColumn).click();
		await selectDropdownOption(page, channelColumn.getByLabel('Column width'), 'Narrow');
		await expectColumnWidth(channelColumn, narrowColumnWidth);
		await expect(composer).toBeVisible();
		await expect(composer.locator('input')).toHaveCount(0);
		await expect(composer.locator('textarea')).toHaveCount(1);
		const submitButton = composer.getByRole('button', { name: 'Post', exact: true });
		await expect(submitButton).toBeVisible();

		const channelInput = composer.getByLabel('Channel message');
		await expect(channelInput).toHaveAttribute('placeholder', 'Message');
		await expect(submitButton).toHaveText('');
		const composerBox = await requiredBox(composer, 'channel composer');
		const inputBox = await requiredBox(channelInput, 'channel composer input');
		const submitButtonBox = await requiredBox(submitButton, 'channel composer submit button');
		expect(Math.round(submitButtonBox.width)).toBe(40);
		expect(inputBox.x).toBeGreaterThanOrEqual(composerBox.x);
		expect(inputBox.x + inputBox.width).toBeLessThanOrEqual(submitButtonBox.x);
		expect(submitButtonBox.x + submitButtonBox.width).toBeLessThanOrEqual(
			composerBox.x + composerBox.width + 2
		);
		await channelInput.focus();
		const addMediaButton = composer.getByRole('button', { name: 'Add media' });
		await expect(addMediaButton).toBeVisible();
		await expect(composer.locator('input[type="file"]')).toHaveCount(1);
		await composer.locator('input[type="file"]').evaluate((input) => {
			input.addEventListener(
				'click',
				() => {
					(input as HTMLInputElement).blur();
				},
				{ once: true }
			);
		});
		await addMediaButton.click();
		await expect(addMediaButton).toBeVisible();
		await expect(composer.locator('input[type="file"]')).toHaveCount(1);
		await columnOptionsButton(channelColumn).click();

		await channelInput.fill('   ');
		await expect(submitButton).toBeDisabled();
		await channelInput.fill(message);
		await channelInput.press('Enter');
		await expect(channelInput).toHaveValue(`${message}\n`);
		await channelInput.fill(message);
		await channelInput.press('ControlOrMeta+Enter');
		await expect(channelInput).toHaveValue('');

		await channelColumn.getByRole('button', { name: 'Column options' }).click();
		await expect(channelColumn.getByTestId('column-settings-scroll')).toBeVisible();
		const childOrder = await channelColumn
			.locator(':scope > *')
			.evaluateAll((children) =>
				children.map((child) => child.getAttribute('data-testid') ?? child.tagName)
			);
		expect(childOrder.indexOf('column-settings-scroll')).toBeLessThan(
			childOrder.indexOf('channel-composer')
		);
		expect(childOrder.indexOf('channel-composer')).toBeLessThan(
			childOrder.indexOf('timeline-scroll')
		);

		await expect
			.poll(() =>
				page.evaluate(
					({ channelId, channelRelay, message, clientTag }) => {
						const events = window.__nostterFakeRelayPublishedEvents ?? [];
						const isChannelMessage = (event: unknown) => {
							const published = event as Record<string, unknown>;
							return (
								published.kind === 42 &&
								JSON.stringify(published.tags) ===
									JSON.stringify([['e', channelId, '', 'root'], clientTag]) &&
								published.content === message
							);
						};
						return (
							events.some(
								({ relay, event }) =>
									new URL(relay).href === 'wss://relay.damus.io/' && isChannelMessage(event)
							) &&
							events.some(
								({ relay, event }) =>
									new URL(relay).href === channelRelay && isChannelMessage(event)
							)
						);
					},
					{ channelId, channelRelay, message, clientTag: nostterClientTag }
				)
			)
			.toBe(true);
	});

	test('keeps the channel composer expanded and publishes selected custom emoji', async ({
		page
	}) => {
		await installFakeNostrRelay(page);
		await openDeck(page, { isLoggedIn: true });

		const channelId = '4'.repeat(64);
		await addPresetColumn(page, 'timeline_channel', { channelTarget: channelId });
		const composer = deckColumns(page).last().getByTestId('channel-composer');
		const textarea = composer.getByLabel('Channel message');
		await textarea.focus();

		await composer.getByRole('button', { name: 'Add emoji' }).click();
		const picker = page.locator('[data-slot="popover-content"] emoji-picker');
		await expect(picker).toBeVisible();
		await waitForComposerCustomEmojis(picker);
		await picker.locator('input[type="search"]').focus();
		await expect(composer.getByRole('button', { name: 'Add media' })).toBeVisible();
		await expect(picker).toBeVisible();

		await dispatchPickerEmoji(picker, { emoji: { name: 'party_2' } });
		await expect(textarea).toHaveValue(':party:');
		await expect(textarea).toBeFocused();
		await composer.getByRole('button', { name: 'Post', exact: true }).click();
		await expect(textarea).toHaveValue('');

		await expect
			.poll(() =>
				page.evaluate(
					({ channelId, emojiUrl, address, clientTag }) =>
						(window.__nostterFakeRelayPublishedEvents ?? []).some(({ event }) => {
							const published = event as Record<string, unknown>;
							return (
								published.kind === 42 &&
								published.content === ':party:' &&
								JSON.stringify(published.tags) ===
									JSON.stringify([
										['e', channelId, '', 'root'],
										['emoji', 'party', emojiUrl, address],
										clientTag
									])
							);
						}),
					{
						channelId,
						emojiUrl: composerEmojiSecondUrl,
						address: composerEmojiSetAddress,
						clientTag: nostterClientTag
					}
				)
			)
			.toBe(true);
	});

	test('completes and publishes a profile mention from a channel composer', async ({ page }) => {
		await installFakeNostrRelay(page);
		await openDeck(page, { isLoggedIn: true });

		const channelId = '4'.repeat(64);
		const channelRelay = 'wss://channel.example/';
		await addPresetColumn(page, 'timeline_channel', {
			channelTarget: neventEncode({
				id: channelId,
				kind: ChannelCreation,
				relays: [channelRelay]
			})
		});

		const composer = deckColumns(page).last().getByTestId('channel-composer');
		const textarea = composer.getByLabel('Channel message');
		await textarea.fill('Channel @Ali');
		const option = composer.getByRole('option', { name: /Alice Relay/ });
		await expect(option).toBeVisible();
		await option.click();
		await expect(textarea).toHaveValue('Channel @Alice Relay ');
		await textarea.press('ControlOrMeta+Enter');
		await expect(textarea).toHaveValue('');

		await expect
			.poll(() =>
				page.evaluate(
					({ channelId, clientTag, canonicalMention, mentionedPubkey }) =>
						(window.__nostterFakeRelayPublishedEvents ?? []).some(({ event }) => {
							const published = event as Record<string, unknown>;
							return (
								published.kind === 42 &&
								JSON.stringify(published.tags) ===
									JSON.stringify([
										['e', channelId, '', 'root'],
										['p', mentionedPubkey],
										clientTag
									]) &&
								published.content === `Channel ${canonicalMention} `
							);
						}),
					{
						channelId,
						clientTag: nostterClientTag,
						canonicalMention: `nostr:${accountNpub}`,
						mentionedPubkey: textEventPubkey
					}
				)
			)
			.toBe(true);
	});

	test('uploads selected images to Blossom media when publishing a channel message', async ({
		page
	}) => {
		const blossomUrl = `https://blossom.band/${'e'.repeat(64)}.webp`;
		let uploadRequests = 0;
		await page.route('https://blossom.band/media', async (route) => {
			uploadRequests += 1;
			const headers = route.request().headers();
			expect(headers.authorization).toMatch(/^Nostr /);
			expect(headers['content-type']).toBe('image/png');
			expect(headers['x-sha-256']).toMatch(/^[0-9a-f]{64}$/);
			await route.fulfill({
				status: 201,
				contentType: 'application/json',
				body: JSON.stringify({
					url: blossomUrl,
					sha256: 'e'.repeat(64),
					size: 128,
					type: 'image/webp',
					uploaded: 100
				})
			});
		});
		await installFakeNostrRelay(page);
		await openDeck(page, { isLoggedIn: true });

		const channelId = '4'.repeat(64);
		const channelRelay = 'wss://channel.example/';
		await addPresetColumn(page, 'timeline_channel', {
			channelTarget: neventEncode({
				id: channelId,
				kind: ChannelCreation,
				relays: [channelRelay]
			})
		});

		const composer = deckColumns(page).last().getByTestId('channel-composer');
		const channelInput = composer.getByLabel('Channel message');
		await channelInput.focus();
		await composer.locator('input[type="file"]').setInputFiles({
			name: 'channel-photo.png',
			mimeType: 'image/png',
			buffer: Buffer.from('fake channel image')
		});
		await expect(
			composer.getByTestId('channel-compose-media-list').getByText('channel-photo.png')
		).toBeVisible();
		expect(uploadRequests).toBe(0);

		await channelInput.fill('Channel with image.');
		await composer.getByRole('button', { name: 'Post', exact: true }).click();

		await expect(channelInput).toHaveValue('');
		expect(uploadRequests).toBe(1);
		await expect
			.poll(() =>
				page.evaluate(
					({ channelId, channelRelay, blossomUrl, clientTag }) =>
						(window.__nostterFakeRelayPublishedEvents ?? []).some(({ relay, event }) => {
							const published = event as Record<string, unknown>;
							return (
								new URL(relay).href === channelRelay &&
								published.kind === 42 &&
								JSON.stringify(published.tags) ===
									JSON.stringify([['e', channelId, '', 'root'], clientTag]) &&
								published.content === `Channel with image.\n${blossomUrl}`
							);
						}),
					{ channelId, channelRelay, blossomUrl, clientTag: nostterClientTag }
				)
			)
			.toBe(true);
	});

	test('pastes images into the channel composer and uploads them when publishing', async ({
		page
	}) => {
		const blossomUrl = `https://blossom.band/${'6'.repeat(64)}.webp`;
		let uploadRequests = 0;
		await page.route('https://blossom.band/media', async (route) => {
			uploadRequests += 1;
			const headers = route.request().headers();
			expect(headers.authorization).toMatch(/^Nostr /);
			expect(headers['content-type']).toBe('image/png');
			expect(headers['x-sha-256']).toMatch(/^[0-9a-f]{64}$/);
			await route.fulfill({
				status: 201,
				contentType: 'application/json',
				body: JSON.stringify({
					url: blossomUrl,
					sha256: '6'.repeat(64),
					size: 128,
					type: 'image/webp',
					uploaded: 100
				})
			});
		});
		await installFakeNostrRelay(page);
		await openDeck(page, { isLoggedIn: true });

		const channelId = '4'.repeat(64);
		const channelRelay = 'wss://channel.example/';
		await addPresetColumn(page, 'timeline_channel', {
			channelTarget: neventEncode({
				id: channelId,
				kind: ChannelCreation,
				relays: [channelRelay]
			})
		});

		const composer = deckColumns(page).last().getByTestId('channel-composer');
		const channelInput = composer.getByLabel('Channel message');
		await channelInput.focus();
		const wasPasteCanceled = await channelInput.evaluate(
			(element, bytes) => {
				const clipboardData = new DataTransfer();
				clipboardData.items.add(
					new File([new Uint8Array(bytes)], '', {
						type: 'image/png'
					})
				);
				const event = new ClipboardEvent('paste', {
					bubbles: true,
					cancelable: true,
					clipboardData
				});
				return !element.dispatchEvent(event);
			},
			Array.from(Buffer.from('pasted channel image'))
		);
		expect(wasPasteCanceled).toBe(true);
		await expect(
			composer.getByTestId('channel-compose-media-list').getByText('pasted-image-1.png')
		).toBeVisible();
		expect(uploadRequests).toBe(0);

		await channelInput.fill('Channel with pasted image.');
		await composer.getByRole('button', { name: 'Post', exact: true }).click();

		await expect(channelInput).toHaveValue('');
		expect(uploadRequests).toBe(1);
		await expect
			.poll(() =>
				page.evaluate(
					({ channelId, channelRelay, blossomUrl, clientTag }) =>
						(window.__nostterFakeRelayPublishedEvents ?? []).some(({ relay, event }) => {
							const published = event as Record<string, unknown>;
							return (
								new URL(relay).href === channelRelay &&
								published.kind === 42 &&
								JSON.stringify(published.tags) ===
									JSON.stringify([['e', channelId, '', 'root'], clientTag]) &&
								published.content === `Channel with pasted image.\n${blossomUrl}`
							);
						}),
					{ channelId, channelRelay, blossomUrl, clientTag: nostterClientTag }
				)
			)
			.toBe(true);
	});

	test('hides the channel composer while logged out', async ({ page }) => {
		await openDeck(page, { isLoggedIn: false });

		await addPresetColumn(page, 'timeline_channel', {
			channelTarget: '4'.repeat(64)
		});

		await expect(deckColumns(page).last().getByTestId('channel-composer')).toBeHidden();
	});

	test('keeps a rejected channel message and shows an error', async ({ page }) => {
		await installFakeNostrRelay(page, { rejectPublish: true });
		await openDeck(page, { isLoggedIn: true });

		await addPresetColumn(page, 'timeline_channel', {
			channelTarget: '4'.repeat(64)
		});

		const composer = deckColumns(page).last().getByTestId('channel-composer');
		const channelInput = composer.getByLabel('Channel message');
		await channelInput.fill('Keep this channel draft.');
		await composer.getByRole('button', { name: 'Post', exact: true }).click();

		await expect(channelInput).toHaveValue('Keep this channel draft.');
		await expect(composer.getByRole('alert')).toHaveText('The relays rejected your post.');
	});

	test('keeps the draft visible when every relay rejects a post', async ({ page }) => {
		await page.addInitScript(() => {
			const target = window as Window & { __nostterCopiedDiagnostics?: string };
			Object.defineProperty(navigator, 'clipboard', {
				configurable: true,
				value: {
					writeText: async (value: string) => {
						target.__nostterCopiedDiagnostics = value;
					}
				}
			});
		});
		await installFakeNostrRelay(page, { rejectPublish: true });
		await openDeck(page, { isLoggedIn: true });

		await sidebar(page).getByRole('button', { name: 'Post' }).click();
		const composer = page.getByRole('region', { name: 'Post' });
		await composer.getByLabel('Post text').fill('Keep this draft.');
		await composer.getByRole('button', { name: 'Post', exact: true }).click();

		await expect(composer).toBeVisible();
		await expect(composer.getByLabel('Post text')).toHaveValue('Keep this draft.');
		await expect(composer.getByRole('alert')).toHaveText('The relays rejected your post.');
		await composer.getByRole('button', { name: 'Copy diagnostics' }).click();
		await expect
			.poll(() =>
				page.evaluate(
					() =>
						(window as Window & { __nostterCopiedDiagnostics?: string })
							.__nostterCopiedDiagnostics ?? ''
				)
			)
			.toContain('"failureReason": "relay-rejected"');
		const copied = await page.evaluate(
			() =>
				(window as Window & { __nostterCopiedDiagnostics?: string }).__nostterCopiedDiagnostics ??
				''
		);
		expect(JSON.parse(copied)).toMatchObject({
			operationType: 'post',
			eventKind: 1,
			accountMethod: 'nip07',
			failingStage: 'publishing',
			failureReason: 'relay-rejected',
			applicationVersion: version
		});
		expect(copied).not.toContain('Keep this draft.');
	});

	test('creates, switches, duplicates, renames, and deletes named column decks', async ({
		page
	}) => {
		await openDeck(page);
		const deckTrigger = sidebar(page).getByRole('button', { name: 'Decks' });

		await deckTrigger.click();
		await page.getByTestId('deck-menu').getByRole('button', { name: 'New deck' }).click();
		const nameDialog = page.getByRole('dialog');
		await nameDialog.getByLabel('Deck name').fill('Work');
		await nameDialog.getByRole('button', { name: 'Save' }).click();
		await expect(deckTrigger).toHaveAttribute('title', 'Work');

		await deckTrigger.click();
		await page.getByTestId('deck-menu').getByTitle('Rename deck').last().click();
		await nameDialog.getByLabel('Deck name').fill('Work feed');
		await nameDialog.getByRole('button', { name: 'Save' }).click();
		await expect(deckTrigger).toHaveAttribute('title', 'Work feed');

		await deckTrigger.click();
		await page.getByTestId('deck-menu').getByTitle('Duplicate deck').last().click();
		await nameDialog.getByLabel('Deck name').fill('Personal');
		await nameDialog.getByRole('button', { name: 'Save' }).click();
		await expect(deckTrigger).toHaveAttribute('title', 'Personal');

		await expect
			.poll(() =>
				page.evaluate(() => {
					const stored = window.localStorage.getItem('nostter:column-decks');
					return stored ? JSON.parse(stored).decks.map((deck: { name: string }) => deck.name) : [];
				})
			)
			.toEqual(['Default', 'Work feed', 'Personal']);

		await deckTrigger.click();
		await page.getByTestId('deck-menu').getByTitle('Delete deck').last().click();
		await page.getByRole('dialog').getByRole('button', { name: 'Delete deck' }).click();
		await expect(deckTrigger).toHaveAttribute('title', 'Work feed');

		await deckTrigger.click();
		await page
			.getByTestId('deck-menu')
			.getByRole('button', { name: 'Default', exact: true })
			.click();
		await expect(deckTrigger).toHaveAttribute('title', 'Default');
		await page.reload();
		await expect(sidebar(page).getByRole('button', { name: 'Decks' })).toHaveAttribute(
			'title',
			'Default'
		);
	});

	test('authenticates an active account when a relay sends a NIP-42 challenge', async ({
		page
	}) => {
		await installFakeNostrRelay(page, { authMode: 'challenge' });
		await openDeck(page, { isLoggedIn: true });
		await addCustomTimelineColumn(page);

		await expect
			.poll(() =>
				page.evaluate(
					(clientAuthKind) =>
						(window.__nostterFakeRelayAuthEvents ?? []).some(({ relay, event }) => {
							const authEvent = event as Record<string, unknown>;
							const tags = authEvent.tags as string[][];
							return (
								authEvent.kind === clientAuthKind &&
								authEvent.pubkey === 'a'.repeat(64) &&
								authEvent.content === '' &&
								tags.some((tag) => tag[0] === 'relay' && tag[1] === relay) &&
								tags.some(
									(tag) => tag[0] === 'challenge' && tag[1] === 'nostter-fake-auth-challenge'
								)
							);
						}),
					ClientAuth
				)
			)
			.toBe(true);
	});

	test('retries a subscription after NIP-42 authentication is required', async ({ page }) => {
		await installFakeNostrRelay(page, { authMode: 'required' });
		await openDeck(page, { isLoggedIn: true });
		await addCustomTimelineColumn(page);

		await expect(page.getByText('Hello from a custom Nostr timeline')).toBeVisible();
		await expect
			.poll(() =>
				page.evaluate(
					(clientAuthKind) =>
						(window.__nostterFakeRelayAuthEvents ?? []).some(
							({ event }) => (event as Record<string, unknown>).kind === clientAuthKind
						),
					ClientAuth
				)
			)
			.toBe(true);
	});

	test('retries a post after NIP-42 authentication is required', async ({ page }) => {
		await installFakeNostrRelay(page, { authMode: 'required' });
		await openDeck(page, { isLoggedIn: true });

		await sidebar(page).getByRole('button', { name: 'Post' }).click();
		const composer = page.getByRole('region', { name: 'Post' });
		await composer.getByLabel('Post text').fill('Published after NIP-42 authentication.');
		await composer.getByLabel('Post text').press('ControlOrMeta+Enter');

		await expect(composer).toBeHidden();
		await expect
			.poll(() =>
				page.evaluate(() => {
					const events = window.__nostterFakeRelayPublishedEvents ?? [];
					return events.filter(({ event }) => {
						const published = event as Record<string, unknown>;
						return (
							published.kind === 1 && published.content === 'Published after NIP-42 authentication.'
						);
					}).length;
				})
			)
			.toBeGreaterThanOrEqual(2);
	});

	test('does not authenticate a relay while logged out', async ({ page }) => {
		await installFakeNostrRelay(page, { authMode: 'challenge' });
		await openDeck(page);
		await addCustomTimelineColumn(page);

		await expect(page.getByText('Hello from a custom Nostr timeline')).toBeVisible();
		await expect
			.poll(() => page.evaluate(() => (window.__nostterFakeRelayAuthEvents ?? []).length))
			.toBe(0);
	});
});
