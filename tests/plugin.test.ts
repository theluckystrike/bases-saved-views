import { describe, expect, it } from 'vitest';
import { App } from 'obsidian-test-mocks/obsidian';
import BasesSavedViewsPlugin from '../src/main';
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/settings';
import { bindPro, resetPro } from '../src/pro';
import manifest from '../manifest.json';

describe('BasesSavedViewsPlugin', () => {
	it('normalizes settings safely from malformed data', () => {
		expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
		const normalized = normalizeSettings({
			embedPathStyle: 'full',
			openInNewTab: true,
			showBookmarkedFirst: false,
			bookmarks: ['Projects.base#Active', 'invalid-no-hash', 'Projects.base#Active'],
			exportAction: 'vault',
			exportFolder: 'Exports',
		});
		expect(normalized.embedPathStyle).toBe('full');
		expect(normalized.openInNewTab).toBe(true);
		expect(normalized.showBookmarkedFirst).toBe(false);
		expect(normalized.bookmarks).toEqual(['Projects.base#Active']);
		expect(normalized.exportAction).toBe('vault');
		expect(normalized.exportFolder).toBe('Exports');
	});

	it('indexes .base files, toggles bookmarks, and applies + undoes presets atomically', async () => {
		const initialBase = [
			'# Keep this comment',
			'views:',
			'  - type: table',
			'    name: Active',
			'    order:',
			'      - file.name',
			'      - status',
		].join('\r\n') + '\r\n';

		const app = App.createConfigured__({
			files: {
				'Work/Projects.base': initialBase,
			},
		});
		const plugin = new BasesSavedViewsPlugin(app as never, manifest as never);
		await plugin.onload();

		try {
			const indexes = await plugin.getAllBaseIndexes();
			expect(indexes).toHaveLength(1);
			expect(indexes[0]!.views.map((v) => v.name)).toEqual(['Active']);

			// Toggle bookmark on and off
			const added = await plugin.toggleBookmark('Work/Projects.base#Active');
			expect(added).toBe(true);
			expect(plugin.settings.bookmarks).toContain('Work/Projects.base#Active');
			const removed = await plugin.toggleBookmark('Work/Projects.base#Active');
			expect(removed).toBe(false);
			expect(plugin.settings.bookmarks).toEqual([]);

			// Enable Pro mock to test atomic preset injection + 1-click Undo
			bindPro({ isPro: () => true } as never);
			const ok = await plugin.applyPresetToBaseFile(
				'Work/Projects.base',
				{
					id: 'p1',
					name: 'Urgent',
					type: 'table',
					columns: ['file.name', 'priority'],
					sort: [{ property: 'priority', direction: 'DESC' }],
					filters: ['priority >= 3'],
					groupBy: null,
					limit: 10,
				},
				'Urgent',
			);
			expect(ok).toBe(true);

			const updated = await plugin.readBaseFileContent('Work/Projects.base');
			expect(updated).toContain('# Keep this comment\r\n');
			expect(updated).toContain('name: Urgent\r\n');

			// Undo restores exact original content including CRLF
			const undone = await plugin.undoLastBaseWrite();
			expect(undone).toBe(true);
			const restored = await plugin.readBaseFileContent('Work/Projects.base');
			expect(restored).toBe(initialBase);
		} finally {
			plugin.onunload();
			resetPro();
		}
	});
});
