import {
	PluginSettingTab,
	type App,
	type Notice,
	type Setting,
	type SettingDefinition,
	type SettingDefinitionItem,
} from 'obsidian';
import {
	proNoticeKind,
	redrawKeepFocus,
	renderProValueCard,
	sponsorsSettingItemsWithWhatPro,
} from './license/github-obsidian';
import { helloSettingItems } from './hello/settings';
import type { BaseSortRule, ViewPresetTemplate } from './base-parser';
import { DEFAULT_EXPORT_FOLDER } from './catalog-export';
import {
	EXPORT_PRO_LEAD,
	JSON_LABEL,
	MARKDOWN_LABEL,
	PLUGIN_ID,
	PRO_LABEL,
	PRO_UI,
	isPro,
	proNotice,
} from './pro';
import type BasesSavedViewsPlugin from './main';

export type EmbedPathStyle = 'shortest' | 'full';
export type ExportActionMode = 'clipboard' | 'vault' | 'both';

export interface BasesSavedViewsSettings {
	/** Shortest unambiguous `.base` filename or full vault path in `![[...]]` embeds. */
	embedPathStyle: EmbedPathStyle;
	/** Open selected `.base` views in a new tab instead of the active leaf. */
	openInNewTab: boolean;
	/** Sort bookmarked views first in the quick-switcher. */
	showBookmarkedFirst: boolean;
	/** Bookmarked view keys (`<basePath>#<viewName>`). */
	bookmarks: string[];
	/** Pro: reusable saved view preset templates. */
	presets: ViewPresetTemplate[];
	/** Pro: how exported Markdown and JSON view catalogs are delivered. */
	exportAction: ExportActionMode;
	/** Pro: vault folder where exported catalog files are saved. */
	exportFolder: string;
}

export const MAX_BOOKMARKS = 200;
export const MAX_PRESETS = 100;

export const EMBED_PATH_CHOICES: Record<EmbedPathStyle, string> = {
	shortest: 'Shortest unique path (e.g. Projects.base#Active)',
	full: 'Always use full vault path (e.g. Work/Projects.base#Active)',
};

export const EXPORT_ACTION_CHOICES: Record<ExportActionMode, string> = {
	both: 'Save file in vault and copy to clipboard',
	vault: 'Save file in vault',
	clipboard: 'Copy to clipboard',
};

export const DEFAULT_SETTINGS: BasesSavedViewsSettings = {
	embedPathStyle: 'shortest',
	openInNewTab: false,
	showBookmarkedFirst: true,
	bookmarks: [],
	presets: [],
	exportAction: 'both',
	exportFolder: DEFAULT_EXPORT_FOLDER,
};

function isEmbedPathStyle(v: unknown): v is EmbedPathStyle {
	return v === 'shortest' || v === 'full';
}

function isExportAction(v: unknown): v is ExportActionMode {
	return v === 'clipboard' || v === 'vault' || v === 'both';
}

function normalizeSortRules(raw: unknown): BaseSortRule[] {
	if (!Array.isArray(raw)) return [];
	const out: BaseSortRule[] = [];
	for (const item of raw) {
		if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
		const rec = item as Record<string, unknown>;
		const property = typeof rec.property === 'string' ? rec.property.trim().slice(0, 120) : '';
		if (!property) continue;
		const direction = rec.direction === 'DESC' ? 'DESC' : 'ASC';
		out.push({ property, direction });
	}
	return out;
}

export function normalizePresets(raw: unknown): ViewPresetTemplate[] {
	if (!Array.isArray(raw)) return [];
	const out: ViewPresetTemplate[] = [];
	const seen = new Set<string>();
	for (const item of raw) {
		if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
		const rec = item as Record<string, unknown>;
		const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 80) : '';
		if (!name) continue;
		const id =
			typeof rec.id === 'string' && rec.id.trim()
				? rec.id.trim().slice(0, 80)
				: `preset-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
		if (seen.has(id)) continue;
		seen.add(id);
		const type = typeof rec.type === 'string' && rec.type.trim() ? rec.type.trim().slice(0, 40) : 'table';
		const columns = Array.isArray(rec.columns)
			? rec.columns
					.filter((c): c is string => typeof c === 'string' && c.trim() !== '')
					.map((c) => c.trim().slice(0, 120))
			: [];
		const filters = Array.isArray(rec.filters)
			? rec.filters
					.filter((f): f is string => typeof f === 'string' && f.trim() !== '')
					.map((f) => f.trim().slice(0, 240))
			: [];
		const groupBy = typeof rec.groupBy === 'string' && rec.groupBy.trim() ? rec.groupBy.trim().slice(0, 120) : null;
		const limit =
			typeof rec.limit === 'number' && Number.isFinite(rec.limit) && rec.limit > 0
				? Math.round(rec.limit)
				: null;
		out.push({
			id,
			name,
			type,
			columns,
			sort: normalizeSortRules(rec.sort),
			filters,
			...(rec.rawFilters !== undefined && rec.rawFilters !== null ? { rawFilters: rec.rawFilters } : {}),
			groupBy,
			limit,
		});
		if (out.length >= MAX_PRESETS) break;
	}
	return out;
}

export function normalizeBookmarks(raw: unknown): string[] {
	if (!Array.isArray(raw)) return [];
	const out: string[] = [];
	const seen = new Set<string>();
	for (const item of raw) {
		if (typeof item !== 'string') continue;
		const trimmed = item.trim();
		if (!trimmed || !trimmed.includes('#') || seen.has(trimmed)) continue;
		seen.add(trimmed);
		out.push(trimmed);
		if (out.length >= MAX_BOOKMARKS) break;
	}
	return out;
}

/** Normalizes `data.json` into a valid settings object without dropping valid entries. */
export function normalizeSettings(raw: unknown): BasesSavedViewsSettings {
	const s = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
	return {
		embedPathStyle: isEmbedPathStyle(s.embedPathStyle) ? s.embedPathStyle : DEFAULT_SETTINGS.embedPathStyle,
		openInNewTab: typeof s.openInNewTab === 'boolean' ? s.openInNewTab : DEFAULT_SETTINGS.openInNewTab,
		showBookmarkedFirst:
			typeof s.showBookmarkedFirst === 'boolean'
				? s.showBookmarkedFirst
				: DEFAULT_SETTINGS.showBookmarkedFirst,
		bookmarks: normalizeBookmarks(s.bookmarks),
		presets: normalizePresets(s.presets),
		exportAction: isExportAction(s.exportAction) ? s.exportAction : DEFAULT_SETTINGS.exportAction,
		exportFolder:
			typeof s.exportFolder === 'string' && s.exportFolder.trim() !== ''
				? s.exportFolder.slice(0, 160)
				: DEFAULT_SETTINGS.exportFolder,
	};
}

export class BasesSavedViewsSettingTab extends PluginSettingTab {
	plugin: BasesSavedViewsPlugin;
	private lastNotice: Notice | null = null;

	constructor(app: App, plugin: BasesSavedViewsPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		return [...this.productSettingDefinitions(), ...helloSettingItems()];
	}

	productSettingDefinitions(): SettingDefinitionItem[] {
		const p = this.plugin;
		const s = p.settings;
		const presetItems: SettingDefinition[] = s.presets.map((preset) => ({
			name: preset.name,
			desc: `${preset.type} · ${preset.columns.length} columns · ${preset.filters.length} filters`,
		}));

		return [
			{
				name: 'Embed link path style',
				desc: 'Choose whether inserted ![[File.base#View]] embeds use the shortest unique filename or the full vault path.',
				control: {
					type: 'dropdown',
					key: 'embedPathStyle',
					options: EMBED_PATH_CHOICES,
					defaultValue: DEFAULT_SETTINGS.embedPathStyle,
				},
			},
			{
				name: 'Open views in a new tab',
				desc: 'Open selected .base views in a new workspace tab instead of replacing the active tab.',
				control: {
					type: 'toggle',
					key: 'openInNewTab',
					defaultValue: DEFAULT_SETTINGS.openInNewTab,
				},
			},
			{
				name: 'Show bookmarked views first',
				desc: 'Prioritize starred views at the top of the quick-switcher list.',
				control: {
					type: 'toggle',
					key: 'showBookmarkedFirst',
					defaultValue: DEFAULT_SETTINGS.showBookmarkedFirst,
				},
			},
			{
				type: 'group',
				heading: `${PRO_LABEL} catalog export`,
				items: [
					{
						name: 'Export destination',
						desc: `${PRO_LABEL}. Choose whether ${MARKDOWN_LABEL} and ${JSON_LABEL} catalog exports save a file in the vault, copy to clipboard, or do both.`,
						control: {
							type: 'dropdown',
							key: 'exportAction',
							options: EXPORT_ACTION_CHOICES,
							defaultValue: DEFAULT_SETTINGS.exportAction,
						},
					},
					{
						name: 'Export folder',
						desc: `${PRO_LABEL}. Vault folder where exported ${MARKDOWN_LABEL} and ${JSON_LABEL} view catalogs are created.`,
						control: {
							type: 'text',
							key: 'exportFolder',
							defaultValue: DEFAULT_SETTINGS.exportFolder,
							placeholder: DEFAULT_EXPORT_FOLDER,
						},
					},
				],
			},
			{
				type: 'list',
				heading: 'Saved view presets',
				emptyState: `No saved view presets yet. Create reusable view presets with ${PRO_LABEL} to inject into any .base file with a dry-run diff preview.`,
				items: presetItems,
				onDelete: (index: number) => {
					void p.deletePresetByIndex(index);
				},
				addItem: {
					name: 'Create view preset',
					action: () => {
						p.openSavePresetModal();
					},
				},
			},
			{
				name: 'Pro catalog value',
				visible: () => !p.pro || proNoticeKind(p.pro) === 'pitch',
				render: (setting: Setting) => {
					setting.settingEl.empty();
					renderProValueCard(setting.settingEl, {
						pluginId: PLUGIN_ID,
						surface: 'settings',
						detail: PRO_UI.proSummary,
					});
				},
			},
			...(p.pro
				? sponsorsSettingItemsWithWhatPro(p.pro, PRO_UI, () => {
						p.openWhatPro();
					})
				: []),
		];
	}

	getControlValue(key: string): unknown {
		if (!isPro()) {
			if (key === 'exportAction') return DEFAULT_SETTINGS.exportAction;
			if (key === 'exportFolder') return DEFAULT_SETTINGS.exportFolder;
		}
		return (this.plugin.settings as unknown as Record<string, unknown>)[key];
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		if (key === 'exportFolder') {
			if (!isPro()) {
				if (!this.lastNotice?.messageEl.isConnected) {
					this.lastNotice = proNotice(EXPORT_PRO_LEAD);
				}
				redrawKeepFocus(this);
				return;
			}
			this.plugin.settings.exportFolder = typeof value === 'string' ? value : '';
			await this.plugin.saveSettings();
			return;
		}
		if (key === 'exportAction') {
			if (!isPro()) {
				if (!this.lastNotice?.messageEl.isConnected) {
					this.lastNotice = proNotice(EXPORT_PRO_LEAD);
				}
				redrawKeepFocus(this);
				return;
			}
			this.plugin.settings.exportAction = isExportAction(value) ? value : DEFAULT_SETTINGS.exportAction;
			await this.plugin.saveSettings();
			return;
		}
		if (key === 'embedPathStyle' || key === 'openInNewTab' || key === 'showBookmarkedFirst') {
			const rawExportFolder = this.plugin.settings.exportFolder;
			this.plugin.settings = {
				...normalizeSettings({ ...this.plugin.settings, [key]: value }),
				exportFolder: rawExportFolder,
			};
			await this.plugin.saveSettings();
		}
	}
}
