import { MarkdownView, Notice, Plugin, TFile, normalizePath, parseYaml } from 'obsidian';
import type { SponsorsManager } from './license/index';
import { createGitHubSponsors } from './license/github-obsidian';
import { setupHello } from './hello/index';
import WHATS_NEW from './whats-new.json';
import {
	canApplyUndo,
	injectViewIntoBaseYaml,
	parseBaseFile,
	type BaseFileIndex,
	type BaseViewEntry,
	type ParseYamlFn,
	type UndoRecord,
	type ViewPresetTemplate,
} from './base-parser';
import {
	buildExportFilePath,
	formatCatalogJson,
	formatCatalogMarkdown,
	type CatalogExportFormat,
} from './catalog-export';
import {
	BasesViewSwitcherModal,
	CatalogExportModal,
	DuplicateViewsModal,
	PresetApplyModal,
	SavePresetModal,
} from './modals';
import {
	DUPLICATE_PRO_LEAD,
	EXPORT_PRO_LEAD,
	PLUGIN_ID,
	PRESET_PRO_LEAD,
	SPONSORS,
	UPGRADE_COMMAND_ID,
	UPGRADE_COMMAND_NAME,
	bindPro,
	bindWhatPro,
	isPro,
	openUpgradePage,
	proNotice,
	resetPro,
} from './pro';
import {
	BasesSavedViewsSettingTab,
	DEFAULT_SETTINGS,
	MAX_BOOKMARKS,
	MAX_PRESETS,
	normalizeSettings,
	type BasesSavedViewsSettings,
} from './settings';
import { openWhatPro } from './what-pro';

function isBaseFile(file: unknown): file is TFile {
	return file instanceof TFile && file.extension.toLowerCase() === 'base';
}

export default class BasesSavedViewsPlugin extends Plugin {
	settings: BasesSavedViewsSettings = { ...DEFAULT_SETTINGS };
	pro: SponsorsManager | null = null;
	private settingTab: BasesSavedViewsSettingTab | null = null;
	private readonly baseCache = new Map<string, BaseFileIndex>();
	private lastUndo: UndoRecord | null = null;

	async onload(): Promise<void> {
		setupHello(this, WHATS_NEW);
		await this.loadSettings();

		this.pro = createGitHubSponsors(this.app, this.manifest.id, SPONSORS, this);
		bindPro(this.pro);
		bindWhatPro(() => this.openWhatPro());
		this.pro.init();
		this.register(this.pro.onChange(() => this.settingTab?.update()));
		this.app.workspace.onLayoutReady(() => {
			void this.pro?.refresh();
		});

		this.settingTab = new BasesSavedViewsSettingTab(this.app, this);
		this.addSettingTab(this.settingTab);

		// Invalidate cached .base index entries when .base files change.
		this.registerEvent(
			this.app.vault.on('modify', (file) => {
				if (isBaseFile(file)) this.baseCache.delete(file.path);
			}),
		);
		this.registerEvent(
			this.app.vault.on('create', (file) => {
				if (isBaseFile(file)) this.baseCache.delete(file.path);
			}),
		);
		this.registerEvent(
			this.app.vault.on('delete', (file) => {
				if (file instanceof TFile && file.extension.toLowerCase() === 'base') {
					this.baseCache.delete(file.path);
					void this.pruneBookmarksOnDelete(file.path);
				}
			}),
		);
		this.registerEvent(
			this.app.vault.on('rename', (file, oldPath) => {
				if (oldPath.toLowerCase().endsWith('.base')) {
					this.baseCache.delete(oldPath);
					void this.migrateBookmarksOnRename(oldPath, file.path);
				}
				if (isBaseFile(file)) this.baseCache.delete(file.path);
			}),
		);

		// Free commands
		this.addCommand({
			id: 'open-view-switcher',
			name: 'Open Bases view switcher',
			callback: () => {
				new BasesViewSwitcherModal(this.app, this).open();
			},
		});

		this.addCommand({
			id: 'open-bookmarked-views',
			name: 'Open bookmarked Bases views',
			callback: () => {
				new BasesViewSwitcherModal(this.app, this, { favoritesOnly: true }).open();
			},
		});

		this.addCommand({
			id: 'insert-view-embed',
			name: 'Insert Bases view embed',
			callback: () => {
				new BasesViewSwitcherModal(this.app, this, { embedMode: true }).open();
			},
		});

		// Pro commands
		this.addCommand({
			id: 'apply-view-preset',
			name: 'Apply saved view preset to a Base',
			callback: () => {
				if (!isPro()) {
					proNotice(PRESET_PRO_LEAD);
					return;
				}
				this.openApplyPresetModal();
			},
		});

		this.addCommand({
			id: 'save-view-preset',
			name: 'Create or save Bases view preset',
			callback: () => {
				if (!isPro()) {
					proNotice(PRESET_PRO_LEAD);
					return;
				}
				this.openSavePresetModal();
			},
		});

		this.addCommand({
			id: 'undo-last-base-write',
			name: 'Undo last .base view change',
			callback: () => {
				if (!isPro()) {
					proNotice(PRESET_PRO_LEAD);
					return;
				}
				void this.undoLastBaseWrite();
			},
		});

		this.addCommand({
			id: 'find-duplicate-views',
			name: 'Find duplicate views across Bases',
			callback: () => {
				if (!isPro()) {
					proNotice(DUPLICATE_PRO_LEAD);
					return;
				}
				new DuplicateViewsModal(this.app, this).open();
			},
		});

		this.addCommand({
			id: 'export-view-catalog',
			name: 'Export Bases view catalog',
			callback: () => {
				if (!isPro()) {
					proNotice(EXPORT_PRO_LEAD);
					return;
				}
				new CatalogExportModal(this.app, this).open();
			},
		});

		this.addCommand({
			id: UPGRADE_COMMAND_ID,
			name: UPGRADE_COMMAND_NAME,
			callback: () => {
				openUpgradePage('command');
			},
		});
	}

	onunload(): void {
		this.baseCache.clear();
		this.lastUndo = null;
		resetPro();
	}

	async loadSettings(): Promise<void> {
		this.settings = normalizeSettings(await this.loadData());
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	getParseYaml(): ParseYamlFn {
		return (yaml: string): unknown => parseYaml(yaml);
	}

	openWhatPro(): void {
		openWhatPro(this.app, this.pro, this.manifest.id || PLUGIN_ID, this.manifest.name);
	}

	openSavePresetModal(initial?: ViewPresetTemplate): void {
		if (!isPro()) {
			proNotice(PRESET_PRO_LEAD);
			return;
		}
		new SavePresetModal(this.app, this, initial).open();
	}

	openApplyPresetModal(initialPreset?: ViewPresetTemplate, initialBasePath?: string): void {
		if (!isPro()) {
			proNotice(PRESET_PRO_LEAD);
			return;
		}
		new PresetApplyModal(this.app, this, initialPreset, initialBasePath).open();
	}

	listBaseFilePaths(): string[] {
		return this.app.vault
			.getFiles()
			.filter((f) => f.extension.toLowerCase() === 'base')
			.map((f) => f.path)
			.sort((a, b) => a.localeCompare(b));
	}

	async readBaseFileContent(path: string): Promise<string | null> {
		const abstract = this.app.vault.getAbstractFileByPath(path);
		if (!(abstract instanceof TFile)) return null;
		return this.app.vault.cachedRead(abstract);
	}

	async getAllBaseIndexes(): Promise<BaseFileIndex[]> {
		const files = this.app.vault
			.getFiles()
			.filter((f) => f.extension.toLowerCase() === 'base')
			.sort((a, b) => a.path.localeCompare(b.path));

		const results: BaseFileIndex[] = [];
		const yamlParser = this.getParseYaml();
		for (const file of files) {
			const cached = this.baseCache.get(file.path);
			if (cached) {
				results.push(cached);
				continue;
			}
			const content = await this.app.vault.cachedRead(file);
			const parsed = parseBaseFile(file.path, content, yamlParser);
			this.baseCache.set(file.path, parsed);
			results.push(parsed);
		}
		return results;
	}

	async toggleBookmark(bookmarkKey: string): Promise<boolean> {
		const idx = this.settings.bookmarks.indexOf(bookmarkKey);
		let added = false;
		if (idx >= 0) {
			this.settings.bookmarks.splice(idx, 1);
		} else {
			if (this.settings.bookmarks.length >= MAX_BOOKMARKS) {
				new Notice(`You can bookmark up to ${MAX_BOOKMARKS} views.`);
				return false;
			}
			this.settings.bookmarks.push(bookmarkKey);
			added = true;
		}
		await this.saveSettings();
		return added;
	}

	async openBaseView(view: BaseViewEntry): Promise<void> {
		const target = `${view.basePath}#${view.name}`;
		await this.app.workspace.openLinkText(target, '', this.settings.openInNewTab);
	}

	async copyEmbedLink(embed: string): Promise<void> {
		try {
			await navigator.clipboard.writeText(embed);
			new Notice(`Copied ${embed}`);
		} catch {
			new Notice('Could not copy embed to clipboard.');
		}
	}

	async insertEmbedIntoActiveEditor(embed: string): Promise<void> {
		const mdView = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (mdView?.editor && mdView.getMode() === 'source') {
			mdView.editor.replaceSelection(embed);
			new Notice(`Inserted ${embed}`);
			return;
		}
		await this.copyEmbedLink(embed);
	}

	async savePreset(preset: ViewPresetTemplate): Promise<void> {
		const idx = this.settings.presets.findIndex((p) => p.id === preset.id);
		if (idx >= 0) {
			this.settings.presets[idx] = preset;
		} else {
			if (this.settings.presets.length >= MAX_PRESETS) {
				new Notice(`You can save up to ${MAX_PRESETS} presets.`);
				return;
			}
			this.settings.presets.push(preset);
		}
		await this.saveSettings();
		this.settingTab?.update();
		new Notice(`Saved view preset "${preset.name}".`);
	}

	async deletePresetByIndex(index: number): Promise<void> {
		if (!isPro()) {
			proNotice(PRESET_PRO_LEAD);
			return;
		}
		if (index < 0 || index >= this.settings.presets.length) return;
		const removed = this.settings.presets.splice(index, 1)[0];
		await this.saveSettings();
		this.settingTab?.update();
		if (removed) new Notice(`Deleted preset "${removed.name}".`);
	}

	async applyPresetToBaseFile(
		basePath: string,
		preset: ViewPresetTemplate,
		viewName: string,
	): Promise<boolean> {
		if (!isPro()) {
			proNotice(PRESET_PRO_LEAD);
			return false;
		}
		const abstract = this.app.vault.getAbstractFileByPath(basePath);
		if (!(abstract instanceof TFile)) {
			new Notice(`Base file not found: ${basePath}`);
			return false;
		}

		let appliedBefore = '';
		let appliedAfter = '';
		let resolvedName = viewName;
		let failureReason: string | null = null;
		const yamlParser = this.getParseYaml();

		await this.app.vault.process(abstract, (current) => {
			const res = injectViewIntoBaseYaml(current, preset, { name: viewName }, yamlParser);
			if (!res.ok) {
				failureReason = res.error ?? 'Could not inject view preset.';
				return current;
			}
			appliedBefore = current;
			appliedAfter = res.after;
			resolvedName = res.resolvedName;
			return res.after;
		});

		if (failureReason) {
			new Notice(failureReason);
			return false;
		}

		this.baseCache.delete(basePath);
		this.lastUndo = {
			basePath,
			viewName: resolvedName,
			beforeContent: appliedBefore,
			afterContent: appliedAfter,
			timestamp: Date.now(),
		};
		new Notice(`Added view "${resolvedName}" to ${basePath}. Run "Undo last .base view change" to revert.`);
		return true;
	}

	async undoLastBaseWrite(): Promise<boolean> {
		if (!this.lastUndo) {
			new Notice('There is no recent .base view change to undo.');
			return false;
		}
		const record = this.lastUndo;
		const abstract = this.app.vault.getAbstractFileByPath(record.basePath);
		if (!(abstract instanceof TFile)) {
			new Notice(`Cannot undo: ${record.basePath} no longer exists.`);
			this.lastUndo = null;
			return false;
		}

		let blockedReason: string | null = null;
		await this.app.vault.process(abstract, (current) => {
			const check = canApplyUndo(current, record);
			if (!check.ok) {
				blockedReason = check.reason;
				return current;
			}
			return record.beforeContent;
		});

		if (blockedReason) {
			new Notice(blockedReason);
			return false;
		}

		this.baseCache.delete(record.basePath);
		this.lastUndo = null;
		new Notice(`Reverted "${record.viewName}" from ${record.basePath}.`);
		return true;
	}

	async exportCatalog(format: CatalogExportFormat, views: readonly BaseViewEntry[]): Promise<void> {
		if (!isPro()) {
			proNotice(EXPORT_PRO_LEAD);
			return;
		}
		const bookmarks = new Set(this.settings.bookmarks);
		const useFull = this.settings.embedPathStyle === 'full';
		const output =
			format === 'json'
				? formatCatalogJson(views, bookmarks, useFull)
				: formatCatalogMarkdown(views, bookmarks, useFull);

		const mode = this.settings.exportAction;
		let savedPath: string | null = null;

		if (mode === 'vault' || mode === 'both') {
			const targetPath = normalizePath(buildExportFilePath(this.settings.exportFolder, format));
			const lastSlash = targetPath.lastIndexOf('/');
			if (lastSlash > 0) {
				const folderPath = targetPath.slice(0, lastSlash);
				if (!this.app.vault.getAbstractFileByPath(folderPath)) {
					await this.app.vault.createFolder(folderPath);
				}
			}
			const existing = this.app.vault.getAbstractFileByPath(targetPath);
			if (existing instanceof TFile) {
				await this.app.vault.process(existing, () => output);
			} else {
				await this.app.vault.create(targetPath, output);
			}
			savedPath = targetPath;
		}

		let clipboardOk = false;
		if (mode === 'clipboard' || mode === 'both') {
			try {
				await navigator.clipboard.writeText(output);
				clipboardOk = true;
			} catch {
				clipboardOk = false;
			}
		}

		if (savedPath && mode === 'both') {
			new Notice(
				clipboardOk
					? `Exported view catalog to ${savedPath} and copied to clipboard.`
					: `Exported view catalog to ${savedPath}. Could not copy to clipboard.`,
			);
		} else if (savedPath) {
			new Notice(`Exported view catalog to ${savedPath}.`);
		} else if (clipboardOk) {
			new Notice('Copied view catalog to clipboard.');
		} else {
			new Notice('Could not copy view catalog to clipboard.');
		}
	}

	private async pruneBookmarksOnDelete(deletedPath: string): Promise<void> {
		const prefix = `${deletedPath}#`;
		const next = this.settings.bookmarks.filter((key) => !key.startsWith(prefix));
		if (next.length !== this.settings.bookmarks.length) {
			this.settings.bookmarks = next;
			await this.saveSettings();
		}
	}

	private async migrateBookmarksOnRename(oldPath: string, newPath: string): Promise<void> {
		const prefix = `${oldPath}#`;
		let changed = false;
		this.settings.bookmarks = this.settings.bookmarks.map((key) => {
			if (key.startsWith(prefix)) {
				changed = true;
				return `${newPath}#${key.slice(prefix.length)}`;
			}
			return key;
		});
		if (changed) {
			await this.saveSettings();
		}
	}
}

export const NOTEMODS_TIER2_META = { cutoff: '2026-12-04T00:00:00Z', oneTimeTier: 690565, monthlyTier: 690564, oneTimeUsd: 29, monthlyUsd: 9 };
