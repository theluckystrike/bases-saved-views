import { browser, expect } from '@wdio/globals';
import { pluginId } from './load';

describe(`${pluginId} settings tab`, function () {
	it('opens the settings tab and renders controls and the Pro value card', async function () {
		const info = await browser.executeObsidian(async ({ app }, id) => {
			interface SettingManager {
				open(): void;
				openTabById(tabId: string): void;
				close(): void;
			}
			const vault = app.vault as unknown as { setConfig?: (k: string, v: unknown) => void };
			vault.setConfig?.('settingsPopoutWindow', false);

			const setting = (app as unknown as { setting: SettingManager }).setting;
			try {
				setting.open();
				setting.openTabById(id);
				await new Promise((r) => setTimeout(r, 600));

				const modal = document.querySelector('.modal-container');
				const text = modal?.textContent ?? '';
				const cta = modal?.querySelector<HTMLAnchorElement>('a.pf-pro-value-card-cta');
				const href = cta?.getAttribute('href') ?? '';
				return { text, href };
			} finally {
				setting.close();
			}
		}, pluginId);

		expect(info.text).toContain('Embed link path style');
		expect(info.text).toContain('Saved view presets');
		expect(info.text).toContain('1 payment unlocks Pro in 170+ NoteMods plugins');
		expect(info.href).toBe('https://notemods.com/pro/go?p=bases-saved-views&s=settings');
	});
});
