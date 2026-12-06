import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Setting } from 'obsidian';
import { App } from 'obsidian-test-mocks/obsidian';
import { PRO_VALUE_HEADLINE, missingGates } from '../src/license/github-obsidian';
import {
	PRO_MONTHLY_CHECKOUT_URL_V2,
	PRO_SPONSOR_CHECKOUT_URL_V2,
	TIER2_CUTOFF_MS,
	monthlySponsorUrl,
	sponsorUrl,
} from '../src/license/github';
import BasesSavedViewsPlugin from '../src/main';
import { PRO_FEATURES } from '../src/pro-features';
import { PRO_UI, SPONSORS, upgradeUrl } from '../src/pro';
import { BasesSavedViewsSettingTab } from '../src/settings';
import manifest from '../manifest.json';

function fakePro(active: boolean) {
	return {
		isPro: () => active,
		hasToken: () => active,
		isChecking: () => false,
		getState: () => ({ status: active ? 'pro' : 'signed-out', lastAttemptAt: 0 }),
		onChange: () => () => undefined,
	};
}

describe('ProValueCard and Pro surface rules', () => {
	it('renders ProValueCard with /pro/go link when free and hides it when Pro', () => {
		const app = App.createConfigured__({ files: { 'Projects.base': 'views: []\n' } });
		const plugin = new BasesSavedViewsPlugin(app as never, manifest as never);
		const tab = new BasesSavedViewsSettingTab(app as never, plugin);
		const row = tab
			.getSettingDefinitions()
			.find((item) => 'name' in item && item.name === 'Pro catalog value');
		expect(row).toBeDefined();
		if (!row || !('render' in row) || !row.render || !('visible' in row) || !row.visible) {
			throw new Error('Missing Pro catalog value row');
		}
		expect(row.visible()).toBe(true);
		const setting = new Setting(document.createElement('div'));
		row.render(setting, {} as never);
		expect(setting.settingEl.textContent).toContain(PRO_VALUE_HEADLINE);
		const link = setting.settingEl.querySelector<HTMLAnchorElement>('a.pf-pro-value-card-cta');
		expect(link?.getAttribute('href')).toBe(
			'https://notemods.com/pro/go?p=bases-saved-views&s=settings',
		);

		plugin.pro = fakePro(true) as never;
		expect(row.visible()).toBe(false);
	});

	it('routes upgradeUrl through /pro/go with zero hardcoded GitHub Sponsors URLs in src/', () => {
		expect(upgradeUrl('command')).toBe('https://notemods.com/pro/go?p=bases-saved-views&s=command');
		const srcDir = join(process.cwd(), 'src');
		for (const file of readdirSync(srcDir)) {
			if (!file.endsWith('.ts')) continue;
			const content = readFileSync(join(srcDir, file), 'utf8');
			expect(content).not.toContain('github.com/sponsors');
		}
	});

	it('keeps every What Pro adds feature backed by a real gate in src/', () => {
		const missing = missingGates(PRO_FEATURES, (rel) => {
			try {
				return readFileSync(join(process.cwd(), rel), 'utf8');
			} catch {
				return null;
			}
		});
		expect(missing).toEqual([]);
	});

	it('exposes dual $29 lifetime and $9/mo monthly checkout URLs with TIER2_CUTOFF_MS and 278+ NoteMods copy', () => {
		expect(TIER2_CUTOFF_MS).toBe(Date.parse('2026-12-04T00:00:00Z'));
		expect(PRO_SPONSOR_CHECKOUT_URL_V2).toContain('tier_id=690565&frequency=one-time');
		expect(PRO_MONTHLY_CHECKOUT_URL_V2).toContain('tier_id=690564&frequency=recurring');
		expect(sponsorUrl({ ...SPONSORS, source: 'bases-saved-views' }, 'all')).toContain(
			'tier_id=690565&frequency=one-time',
		);
		expect(monthlySponsorUrl({ ...SPONSORS, source: 'bases-saved-views' }, 'all')).toContain(
			'tier_id=690564&frequency=recurring',
		);
		expect(PRO_VALUE_HEADLINE).toContain('278+ NoteMods');
		expect(PRO_UI.priceText).toContain('$29');
		expect(PRO_UI.priceText).toContain('$9/mo');
		expect(PRO_UI.priceText).toContain('cancel anytime');
		expect(PRO_UI.priceText).toContain('278+ NoteMods');
	});
});
