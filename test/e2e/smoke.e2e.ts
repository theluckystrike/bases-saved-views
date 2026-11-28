import { browser, expect } from '@wdio/globals';
import { pluginId, reloadPlugin } from './load';

describe(`${pluginId} smoke test`, function () {
	it('is enabled and reloads with no console errors', async function () {
		const state = await reloadPlugin(pluginId);
		expect(state).toEqual({ enabled: true, reloaded: true, errors: [] });
	});

	it('opens the Bases view switcher command cleanly', async function () {
		await browser.executeObsidianCommand(`${pluginId}:open-view-switcher`);
		await browser.waitUntil(
			async () => {
				return browser.executeObsidian(() => Boolean(document.querySelector('.bsv-switcher-modal')));
			},
			{ timeout: 5000 },
		);
		const count = await browser.executeObsidian(() => {
			const n = document.querySelectorAll('.bsv-view-item').length;
			document.querySelector<HTMLElement>('.modal-close-button')?.click();
			return n;
		});
		expect(count).toBeGreaterThanOrEqual(4);
	});
});
