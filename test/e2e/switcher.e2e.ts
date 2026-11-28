import { browser, expect } from '@wdio/globals';
import { obsidianPage } from 'wdio-obsidian-service';
import { pluginId } from './load';

describe(`${pluginId} view switcher and embed insertion`, function () {
	it('indexes .base views, filters them, bookmarks a view, and inserts an embed', async function () {
		await obsidianPage.openFile('Dashboard.md');

		const result = await browser.executeObsidian(async ({ app, obsidian }, id) => {
			interface Commands {
				executeCommandById(cmdId: string): boolean;
			}
			// Ensure Dashboard.md is in source/edit mode so editor.replaceSelection works.
			const leaf = app.workspace.getMostRecentLeaf();
			if (leaf) {
				const st = leaf.getViewState();
				await leaf.setViewState({ ...st, state: { ...st.state, mode: 'source' } });
				await new Promise((r) => setTimeout(r, 300));
			}

			(app as unknown as { commands: Commands }).commands.executeCommandById(
				`${id}:open-view-switcher`,
			);
			await new Promise((r) => setTimeout(r, 500));

			const initialCount = document.querySelectorAll('.bsv-view-item').length;

			const input = document.querySelector<HTMLInputElement>('.bsv-search-input');
			if (input) {
				input.value = 'Active sprint';
				input.dispatchEvent(new Event('input', { bubbles: true }));
				await new Promise((r) => setTimeout(r, 250));
			}

			const filteredNames = Array.from(document.querySelectorAll('.bsv-view-name')).map((el) =>
				(el.textContent ?? '').trim(),
			);
			const embedPreview =
				document.querySelector('.bsv-embed-code')?.textContent?.trim() ?? '';

			// Toggle bookmark star on the first result
			const star = document.querySelector<HTMLButtonElement>('.bsv-star-btn');
			star?.click();
			await new Promise((r) => setTimeout(r, 250));
			const isStarred =
				document.querySelector('.bsv-star-btn')?.classList.contains('is-starred') ?? false;

			// Click Insert embed
			const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('.bsv-actions button'));
			const insertBtn = buttons.find((b) => b.textContent?.trim() === 'Insert embed');
			insertBtn?.click();
			await new Promise((r) => setTimeout(r, 400));

			const mdView = app.workspace.getActiveViewOfType(obsidian.MarkdownView);
			const editorText = mdView?.editor.getValue() ?? '';

			return { initialCount, filteredNames, embedPreview, isStarred, editorText };
		}, pluginId);

		expect(result.initialCount).toBeGreaterThanOrEqual(4);
		expect(result.filteredNames).toContain('Active sprint');
		expect(result.embedPreview).toBe('![[Projects.base#Active sprint]]');
		expect(result.isStarred).toBe(true);
		expect(result.editorText).toContain('![[Projects.base#Active sprint]]');
	});
});
