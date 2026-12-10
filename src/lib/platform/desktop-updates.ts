import { isTauri } from '@tauri-apps/api/core';

export async function checkDesktopUpdate() {
	if (import.meta.env.DEV || !isTauri()) {
		return null;
	}

	try {
		const { check } = await import('@tauri-apps/plugin-updater');
		const update = await check();
		if (!update) {
			return null;
		}

		return {
			version: update.version,
			async install() {
				const { relaunch } = await import('@tauri-apps/plugin-process');
				// The Windows installer exits the app. macOS and Linux return here to relaunch.
				await update.downloadAndInstall();
				await relaunch();
			},
			close: () => update.close()
		};
	} catch {
		return null;
	}
}
