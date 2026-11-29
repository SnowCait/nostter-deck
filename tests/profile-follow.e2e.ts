import { expect, test } from '@playwright/test';
import { Contacts, ShortTextNote } from 'nostr-tools/kinds';
import { addCustomTimelineColumn, deckColumns, openDeck } from './helpers/deck-page';
import { installFakeNostrRelay } from './helpers/fake-nostr-relay';

for (const rejectPublish of [false, true]) {
	test(
		rejectPublish
			? 'shows the rolled back follow state when relays reject it'
			: 'follows and unfollows from a profile',
		async ({ page }) => {
			await installFakeNostrRelay(page, { rejectPublish });
			await openDeck(page, { isLoggedIn: true });
			await addCustomTimelineColumn(page, { filters: [{ kinds: [ShortTextNote], limit: 20 }] });

			const timeline = deckColumns(page).first();
			const profile = page.getByTestId('profile-column');
			const followButton = profile.getByRole('button', { name: 'Follow', exact: true });

			if (!rejectPublish) {
				const ownProfile = timeline
					.getByRole('button', { name: "Open Alice Relay's profile" })
					.first();
				await ownProfile.click();
				await expect(profile).toBeVisible();
				await expect(
					profile.getByRole('button', { name: /^(Follow|Following|Loading follow list…)$/ })
				).toHaveCount(0);
			}

			await timeline
				.getByText('Long post starts here.', { exact: false })
				.first()
				.locator('xpath=ancestor::article')
				.getByRole('button', { name: /Open .* profile/ })
				.first()
				.click();

			await followButton.click();

			if (rejectPublish) {
				await expect(profile.getByRole('alert')).toHaveText(
					'Could not save your follow changes. You can try the action again.'
				);
				await expect(followButton).toBeEnabled();
			} else {
				const followingButton = profile.getByRole('button', { name: 'Following', exact: true });
				await expect(followingButton).toBeEnabled();
				await followingButton.click();
				await expect(followButton).toBeEnabled();
				await expect
					.poll(() =>
						page.evaluate((kind) => {
							const events = (window.__nostterFakeRelayPublishedEvents ?? []).map(
								({ event }) => event as { kind: number; tags: string[][] }
							);
							return [
								...new Set(
									events
										.filter((event) => event.kind === kind)
										.map((event) => JSON.stringify(event.tags))
								)
							];
						}, Contacts)
					)
					.toEqual([JSON.stringify([['p', 'e'.repeat(64), '']]), JSON.stringify([])]);
			}
		}
	);
}
