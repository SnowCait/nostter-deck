import { expect, test, type Page } from '@playwright/test';
import { openDeck } from './helpers/deck-page';

async function mockTauri(
	page: Page,
	check: () => unknown,
	install = async () => {},
	desktop = true
) {
	const commands: string[] = [];
	await page.exposeFunction('updaterTestInvoke', async (command: string) => {
		commands.push(command);
		switch (command) {
			case 'plugin:updater|check':
				return check();
			case 'plugin:updater|download_and_install':
				return install();
		}
	});
	await page.addInitScript((desktop) => {
		Object.defineProperty(window, 'isTauri', { value: desktop });
		Object.defineProperty(window, '__TAURI_INTERNALS__', {
			value: {
				invoke: Reflect.get(window, 'updaterTestInvoke'),
				transformCallback: () => 0
			}
		});
	}, desktop);
	return commands;
}

test('offers the update again after deferral and reports installation failures', async ({
	page
}) => {
	const installation = Promise.withResolvers<void>();
	let attempts = 0;
	const commands = await mockTauri(
		page,
		() => ({ rid: 1, currentVersion: '1.0.0', version: '2.0.0' }),
		async () => {
			if (++attempts === 1) {
				await installation.promise;
			}
		}
	);
	await openDeck(page);
	const prompt = page.getByRole('dialog', { name: 'Update available' });
	await expect(prompt.getByText(/Version 2\.0\.0 is available/)).toBeVisible();
	await prompt.getByRole('button', { name: 'Later' }).click();
	await expect(prompt).toBeHidden();
	await expect.poll(() => commands).toEqual(['plugin:updater|check', 'plugin:resources|close']);

	await page.reload();
	await prompt.getByRole('button', { name: 'Install update' }).click();
	await expect(prompt.getByRole('button', { name: 'Installing update…' })).toBeDisabled();
	await expect(prompt.getByRole('button', { name: 'Later' })).toBeDisabled();
	await page.keyboard.press('Escape');
	await expect(prompt).toBeVisible();
	await page.locator('[data-slot="dialog-overlay"]').click({ position: { x: 5, y: 5 } });
	await expect(prompt).toBeVisible();
	await expect.poll(() => attempts).toBe(1);
	installation.reject(new Error('Download failed'));
	await expect(prompt.getByRole('alert')).toHaveText('The update could not be completed.');

	await prompt.getByRole('button', { name: 'Install update' }).click();
	await expect
		.poll(() => commands.slice(-2))
		.toEqual(['plugin:updater|download_and_install', 'plugin:process|restart']);
});

for (const scenario of ['up to date', 'check failed', 'web'] as const) {
	test(`keeps the deck usable without an update prompt when ${scenario}`, async ({ page }) => {
		const commands = await mockTauri(
			page,
			() => {
				if (scenario === 'check failed') {
					throw new Error('Check failed');
				}
				return null;
			},
			undefined,
			scenario !== 'web'
		);
		await openDeck(page);
		await page.getByRole('button', { name: 'Add column' }).first().click();
		await expect(page.getByRole('dialog', { name: 'Add column' })).toBeVisible();
		await expect(page.getByRole('dialog', { name: 'Update available' })).toHaveCount(0);
		expect(commands).toEqual(scenario === 'web' ? [] : ['plugin:updater|check']);
	});
}
