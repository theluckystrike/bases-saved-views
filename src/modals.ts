// Modals for Bases Saved Views: fuzzy view quick-switcher & inspector, preset creator,
// preset applier / cloner with dry-run YAML diff preview, duplicate view detector, and catalog export.
import { Modal, Notice, type App } from 'obsidian';
import {
	buildBaseEmbedLink,
	findDuplicateViews,
	injectViewIntoBaseYaml,
	rankViews,
	viewToPreset,
	type BaseSortRule,
	type BaseViewEntry,
	type RankedView,
	type ViewPresetTemplate,
} from './base-parser';
import {
	formatCatalogJson,
	formatCatalogMarkdown,
	type CatalogExportFormat,
} from './catalog-export';
import {
	JSON_LABEL,
	MARKDOWN_LABEL,
	PRESET_PRO_LEAD,
	YAML_LABEL,
	isPro,
	proLabel,
	proNotice,
} from './pro';
import type BasesSavedViewsPlugin from './main';

export interface SwitcherModalOptions {
	favoritesOnly?: boolean;
	embedMode?: boolean;
}

/** Fuzzy Quick-Switcher & live View Inspector across all `.base` files in the vault. */
export class BasesViewSwitcherModal extends Modal {
	private readonly plugin: BasesSavedViewsPlugin;
	private readonly embedMode: boolean;
	private favoritesOnly: boolean;
	private allViews: BaseViewEntry[] = [];
	private allBasePaths: string[] = [];
	private filtered: RankedView[] = [];
	private selectedIndex = 0;
	private query = '';

	private searchInputEl: HTMLInputElement | null = null;
	private favToggleBtn: HTMLButtonElement | null = null;
	private countEl: HTMLElement | null = null;
	private listEl: HTMLElement | null = null;
	private inspectorEl: HTMLElement | null = null;
	private isClosed = false;

	constructor(app: App, plugin: BasesSavedViewsPlugin, options: SwitcherModalOptions = {}) {
		super(app);
		this.plugin = plugin;
		this.favoritesOnly = options.favoritesOnly ?? false;
		this.embedMode = options.embedMode ?? false;
	}

	onOpen(): void {
		this.isClosed = false;
		this.modalEl.addClass('bsv-modal', 'bsv-switcher-modal');
		this.setTitle(this.embedMode ? 'Insert Bases view embed' : 'Bases view switcher');
		const { contentEl } = this;
		contentEl.empty();

		const toolbar = contentEl.createDiv({ cls: 'bsv-toolbar' });
		this.searchInputEl = toolbar.createEl('input', {
			type: 'search',
			cls: 'bsv-search-input',
			placeholder: 'Filter views by name, base file, type, column, or filter...',
			attr: {
				'aria-label': 'Filter Bases views',
				'aria-controls': 'bsv-view-listbox',
			},
		});

		this.favToggleBtn = toolbar.createEl('button', {
			type: 'button',
			cls: 'bsv-fav-filter-btn',
			text: 'Favorites',
			attr: { 'aria-pressed': this.favoritesOnly ? 'true' : 'false' },
		});
		this.favToggleBtn.toggleClass('is-active', this.favoritesOnly);
		this.favToggleBtn.addEventListener('click', () => {
			this.favoritesOnly = !this.favoritesOnly;
			this.favToggleBtn?.toggleClass('is-active', this.favoritesOnly);
			this.favToggleBtn?.setAttr('aria-pressed', this.favoritesOnly ? 'true' : 'false');
			this.updateList();
		});

		this.countEl = contentEl.createDiv({
			cls: 'bsv-status-line',
			attr: { role: 'status', 'aria-live': 'polite' },
		});

		const split = contentEl.createDiv({ cls: 'bsv-split' });
		this.listEl = split.createDiv({
			cls: 'bsv-view-list',
			attr: {
				id: 'bsv-view-listbox',
				role: 'listbox',
				'aria-label': 'Matching Bases views',
			},
		});
		this.inspectorEl = split.createDiv({
			cls: 'bsv-inspector',
			attr: { role: 'region', 'aria-label': 'Selected view inspector' },
		});

		this.searchInputEl.addEventListener('input', () => {
			this.query = this.searchInputEl?.value ?? '';
			this.selectedIndex = 0;
			this.updateList();
		});

		this.searchInputEl.addEventListener('keydown', (e: KeyboardEvent) => {
			if (e.isComposing) return;
			if (e.key === 'ArrowDown') {
				e.preventDefault();
				this.moveSelection(1);
			} else if (e.key === 'ArrowUp') {
				e.preventDefault();
				this.moveSelection(-1);
			} else if (e.key === 'Home' && this.filtered.length > 0) {
				e.preventDefault();
				this.selectedIndex = 0;
				this.renderList();
				this.renderInspector();
			} else if (e.key === 'End' && this.filtered.length > 0) {
				e.preventDefault();
				this.selectedIndex = this.filtered.length - 1;
				this.renderList();
				this.renderInspector();
			} else if (e.key === 'Enter') {
				e.preventDefault();
				const item = this.filtered[this.selectedIndex];
				if (!item) return;
				if (this.embedMode) {
					void this.handleInsertEmbed(item.view);
				} else {
					void this.handleOpenView(item.view);
				}
			}
		});

		void this.loadViews();
		this.searchInputEl.focus();
	}

	onClose(): void {
		this.isClosed = true;
		this.searchInputEl = null;
		this.favToggleBtn = null;
		this.countEl = null;
		this.listEl = null;
		this.inspectorEl = null;
		this.modalEl.removeClass('bsv-modal', 'bsv-switcher-modal');
		this.contentEl.empty();
	}

	private async loadViews(): Promise<void> {
		try {
			const index = await this.plugin.getAllBaseIndexes();
			if (this.isClosed) return;
			this.allBasePaths = index.map((b) => b.path);
			this.allViews = index.flatMap((b) => b.views);
			this.updateList();
		} catch {
			if (this.isClosed) return;
			this.countEl?.setText('Unable to load .base views right now.');
		}
	}

	private moveSelection(delta: number): void {
		if (this.filtered.length === 0) return;
		this.selectedIndex = (this.selectedIndex + delta + this.filtered.length) % this.filtered.length;
		this.renderList();
		this.renderInspector();
		const activeEl = this.listEl?.querySelector<HTMLElement>('.bsv-view-item.is-selected');
		activeEl?.scrollIntoView({ block: 'nearest' });
	}

	private updateList(): void {
		const bookmarks = new Set(this.plugin.settings.bookmarks);
		this.filtered = rankViews(this.allViews, this.query, bookmarks, {
			favoritesOnly: this.favoritesOnly,
			bookmarkedFirst: this.plugin.settings.showBookmarkedFirst,
		});
		if (this.selectedIndex >= this.filtered.length) {
			this.selectedIndex = Math.max(0, this.filtered.length - 1);
		}
		if (this.countEl) {
			const favCount = this.allViews.filter((v) => bookmarks.has(v.bookmarkKey)).length;
			this.countEl.setText(
				`${this.filtered.length} of ${this.allViews.length} view${this.allViews.length === 1 ? '' : 's'} · ${this.allBasePaths.length} Base file${this.allBasePaths.length === 1 ? '' : 's'} · ${favCount} bookmarked`,
			);
		}
		this.renderList();
		this.renderInspector();
	}

	private renderList(): void {
		if (!this.listEl) return;
		this.listEl.empty();

		if (this.filtered.length === 0) {
			const empty = this.listEl.createDiv({ cls: 'bsv-empty' });
			empty.setText(
				this.allViews.length === 0
					? 'No .base files with views found in this vault.'
					: this.favoritesOnly
						? 'No bookmarked views match this filter.'
						: 'No views match your search.',
			);
			return;
		}

		this.filtered.forEach((ranked, idx) => {
			const { view, bookmarked } = ranked;
			const optionId = `bsv-view-option-${idx}`;
			const isSelected = idx === this.selectedIndex;
			const row = this.listEl!.createDiv({
				cls: isSelected ? 'bsv-view-item is-selected' : 'bsv-view-item',
				attr: { id: optionId, role: 'option', 'aria-selected': isSelected ? 'true' : 'false' },
			});
			if (isSelected) {
				this.searchInputEl?.setAttr('aria-activedescendant', optionId);
			}

			const starBtn = row.createEl('button', {
				type: 'button',
				cls: bookmarked ? 'bsv-star-btn is-starred' : 'bsv-star-btn',
				text: bookmarked ? '★' : '☆',
				attr: {
					'aria-label': bookmarked ? `Remove bookmark for ${view.name}` : `Bookmark ${view.name}`,
				},
			});
			starBtn.addEventListener('click', (ev) => {
				ev.stopPropagation();
				void this.plugin.toggleBookmark(view.bookmarkKey).then(() => {
					this.updateList();
				});
			});

			const meta = row.createDiv({ cls: 'bsv-view-meta' });
			const titleLine = meta.createDiv({ cls: 'bsv-view-title-row' });
			titleLine.createSpan({ cls: 'bsv-view-name', text: view.name });
			titleLine.createSpan({ cls: 'bsv-type-badge', text: view.type });

			meta.createDiv({ cls: 'bsv-view-path', text: view.basePath });

			row.addEventListener('click', () => {
				this.selectedIndex = idx;
				this.renderList();
				this.renderInspector();
			});
			row.addEventListener('dblclick', () => {
				if (this.embedMode) {
					void this.handleInsertEmbed(view);
				} else {
					void this.handleOpenView(view);
				}
			});
		});
	}

	private renderInspector(): void {
		if (!this.inspectorEl) return;
		this.inspectorEl.empty();
		const selected = this.filtered[this.selectedIndex];
		if (!selected) {
			this.inspectorEl.createDiv({
				cls: 'bsv-inspector-empty',
				text: 'Select a view to inspect its columns, filters, and sort rules.',
			});
			return;
		}

		const { view } = selected;
		const useFull = this.plugin.settings.embedPathStyle === 'full';
		const embed = buildBaseEmbedLink(view.basePath, view.name, this.allBasePaths, useFull);

		const header = this.inspectorEl.createDiv({ cls: 'bsv-inspector-header' });
		header.createEl('h3', { text: view.name });
		header.createDiv({ cls: 'bsv-inspector-sub', text: `${view.basePath} · ${view.type}` });

		// Columns
		const colSec = this.inspectorEl.createDiv({ cls: 'bsv-inspector-section' });
		colSec.createDiv({ cls: 'bsv-section-label', text: 'Columns' });
		if (view.columns.length > 0) {
			const chips = colSec.createDiv({ cls: 'bsv-chips' });
			for (const col of view.columns) {
				chips.createSpan({ cls: 'bsv-chip', text: col });
			}
		} else {
			colSec.createDiv({ cls: 'bsv-muted', text: 'Default columns' });
		}

		// Sort rules
		const sortSec = this.inspectorEl.createDiv({ cls: 'bsv-inspector-section' });
		sortSec.createDiv({ cls: 'bsv-section-label', text: 'Sort' });
		if (view.sort.length > 0) {
			const chips = sortSec.createDiv({ cls: 'bsv-chips' });
			for (const rule of view.sort) {
				chips.createSpan({ cls: 'bsv-chip', text: `${rule.property} ${rule.direction}` });
			}
		} else {
			sortSec.createDiv({ cls: 'bsv-muted', text: 'None' });
		}

		// Filters
		const filterSec = this.inspectorEl.createDiv({ cls: 'bsv-inspector-section' });
		filterSec.createDiv({ cls: 'bsv-section-label', text: 'Filters' });
		const allFilters = [
			...view.viewFilters.map((f) => ({ scope: 'View', text: f })),
			...view.baseFilters.map((f) => ({ scope: 'Base', text: f })),
		];
		if (allFilters.length > 0) {
			const ul = filterSec.createEl('ul', { cls: 'bsv-filter-list' });
			for (const f of allFilters) {
				const li = ul.createEl('li');
				li.createSpan({ cls: 'bsv-filter-scope', text: `${f.scope}: ` });
				li.createEl('code', { text: f.text });
			}
		} else {
			filterSec.createDiv({ cls: 'bsv-muted', text: 'No filters' });
		}

		if (view.groupBy || view.limit !== null) {
			const extraSec = this.inspectorEl.createDiv({ cls: 'bsv-inspector-section' });
			extraSec.createDiv({ cls: 'bsv-section-label', text: 'Layout' });
			const parts: string[] = [];
			if (view.groupBy) parts.push(`Group by: ${view.groupBy}`);
			if (view.limit !== null) parts.push(`Limit: ${view.limit}`);
			extraSec.createDiv({ cls: 'bsv-muted', text: parts.join(' · ') });
		}

		// Embed preview
		const embedSec = this.inspectorEl.createDiv({ cls: 'bsv-inspector-section' });
		embedSec.createDiv({ cls: 'bsv-section-label', text: 'Embed syntax' });
		embedSec.createEl('code', { cls: 'bsv-embed-code', text: embed });

		// Action buttons
		const actions = this.inspectorEl.createDiv({ cls: 'bsv-actions' });

		const openBtn = actions.createEl('button', {
			type: 'button',
			cls: this.embedMode ? 'bsv-btn' : 'bsv-btn mod-cta',
			text: 'Open view',
		});
		openBtn.addEventListener('click', () => void this.handleOpenView(view));

		const insertBtn = actions.createEl('button', {
			type: 'button',
			cls: this.embedMode ? 'bsv-btn mod-cta' : 'bsv-btn',
			text: 'Insert embed',
		});
		insertBtn.addEventListener('click', () => void this.handleInsertEmbed(view));

		const copyBtn = actions.createEl('button', {
			type: 'button',
			cls: 'bsv-btn',
			text: 'Copy embed',
		});
		copyBtn.addEventListener('click', () => {
			void this.plugin.copyEmbedLink(embed);
		});

		const savePresetBtn = actions.createEl('button', {
			type: 'button',
			cls: 'bsv-btn',
			text: isPro() ? 'Save as preset' : proLabel('Save as preset'),
		});
		savePresetBtn.addEventListener('click', () => {
			if (!isPro()) {
				proNotice(PRESET_PRO_LEAD);
				return;
			}
			this.close();
			this.plugin.openSavePresetModal(viewToPreset(view));
		});

		const cloneBtn = actions.createEl('button', {
			type: 'button',
			cls: 'bsv-btn',
			text: isPro() ? 'Clone to .base' : proLabel('Clone to .base'),
		});
		cloneBtn.addEventListener('click', () => {
			if (!isPro()) {
				proNotice(PRESET_PRO_LEAD);
				return;
			}
			this.close();
			this.plugin.openApplyPresetModal(viewToPreset(view, `${view.name} copy`), view.basePath);
		});
	}

	private async handleOpenView(view: BaseViewEntry): Promise<void> {
		this.close();
		await this.plugin.openBaseView(view);
	}

	private async handleInsertEmbed(view: BaseViewEntry): Promise<void> {
		const useFull = this.plugin.settings.embedPathStyle === 'full';
		const embed = buildBaseEmbedLink(view.basePath, view.name, this.allBasePaths, useFull);
		this.close();
		await this.plugin.insertEmbedIntoActiveEditor(embed);
	}
}

/** Pro modal: create or save a reusable view preset template. */
export class SavePresetModal extends Modal {
	private readonly plugin: BasesSavedViewsPlugin;
	private readonly initial: ViewPresetTemplate | null;

	constructor(app: App, plugin: BasesSavedViewsPlugin, initial?: ViewPresetTemplate) {
		super(app);
		this.plugin = plugin;
		this.initial = initial ?? null;
	}

	onOpen(): void {
		this.modalEl.addClass('bsv-modal', 'bsv-form-modal');
		this.setTitle('Save Bases view preset');
		const { contentEl } = this;
		contentEl.empty();

		const nameInput = this.addField(contentEl, 'Preset name', 'text', this.initial?.name ?? '', 'e.g. High priority triage');
		const typeSelect = this.addSelectField(contentEl, 'View type', ['table', 'cards', 'list', 'map'], this.initial?.type ?? 'table');
		const colsInput = this.addField(
			contentEl,
			'Columns (comma-separated)',
			'text',
			(this.initial?.columns ?? ['file.name', 'status', 'priority']).join(', '),
			'file.name, status, priority',
		);
		const sortInput = this.addField(
			contentEl,
			'Sort rules (comma-separated, e.g. priority DESC)',
			'text',
			(this.initial?.sort ?? []).map((s) => `${s.property} ${s.direction}`).join(', '),
			'priority DESC, due ASC',
		);
		const initialFiltersText = (this.initial?.filters ?? []).join('\n');
		const filtersInput = this.addTextArea(
			contentEl,
			'Filters (one expression per line)',
			initialFiltersText,
			'status != "done"',
		);
		const groupByInput = this.addField(
			contentEl,
			'Group by (optional, e.g. status (ASC))',
			'text',
			this.initial?.groupBy ?? '',
			'status (ASC)',
		);
		const limitInput = this.addField(
			contentEl,
			'Row limit (optional)',
			'number',
			this.initial?.limit ? String(this.initial.limit) : '',
			'50',
		);

		const footer = contentEl.createDiv({ cls: 'bsv-modal-footer' });
		const cancelBtn = footer.createEl('button', { type: 'button', cls: 'bsv-btn', text: 'Cancel' });
		cancelBtn.addEventListener('click', () => this.close());

		const saveBtn = footer.createEl('button', { type: 'button', cls: 'bsv-btn mod-cta', text: 'Save preset' });
		saveBtn.addEventListener('click', () => {
			const name = nameInput.value.trim();
			if (!name) {
				new Notice('Enter a preset name.');
				nameInput.focus();
				return;
			}
			const columns = colsInput.value
				.split(',')
				.map((s) => s.trim())
				.filter(Boolean);
			const sort: BaseSortRule[] = sortInput.value
				.split(',')
				.map((s) => s.trim())
				.filter(Boolean)
				.map((token) => {
					const parts = token.split(/\s+/);
					const dir = parts[parts.length - 1]?.toUpperCase();
					if (parts.length > 1 && (dir === 'ASC' || dir === 'DESC')) {
						return { property: parts.slice(0, -1).join(' '), direction: dir };
					}
					return { property: token, direction: 'ASC' };
				});
			const filters = filtersInput.value
				.split(/\r?\n/)
				.map((s) => s.trim())
				.filter(Boolean);
			const keepRawFilters =
				this.initial?.rawFilters !== undefined && filtersInput.value === initialFiltersText;
			const groupBy = groupByInput.value.trim() || null;
			const limitNum = limitInput.value.trim() ? Number(limitInput.value.trim()) : null;
			const limit = limitNum !== null && Number.isFinite(limitNum) && limitNum > 0 ? Math.round(limitNum) : null;

			const preset: ViewPresetTemplate = {
				id: this.initial?.id ?? `preset-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`,
				name,
				type: typeSelect.value || 'table',
				columns,
				sort,
				filters,
				...(keepRawFilters ? { rawFilters: this.initial?.rawFilters } : {}),
				groupBy,
				limit,
			};
			void this.plugin.savePreset(preset).then(() => {
				this.close();
			});
		});

		nameInput.focus();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private addField(
		parent: HTMLElement,
		label: string,
		type: string,
		value: string,
		placeholder: string,
	): HTMLInputElement {
		const row = parent.createDiv({ cls: 'bsv-field' });
		row.createEl('label', { cls: 'bsv-field-label', text: label });
		return row.createEl('input', { type, cls: 'bsv-field-input', value, placeholder });
	}

	private addSelectField(
		parent: HTMLElement,
		label: string,
		options: string[],
		selected: string,
	): HTMLSelectElement {
		const row = parent.createDiv({ cls: 'bsv-field' });
		row.createEl('label', { cls: 'bsv-field-label', text: label });
		const select = row.createEl('select', { cls: 'bsv-field-select' });
		for (const opt of options) {
			const el = select.createEl('option', { value: opt, text: opt });
			if (opt === selected) el.selected = true;
		}
		return select;
	}

	private addTextArea(parent: HTMLElement, label: string, value: string, placeholder: string): HTMLTextAreaElement {
		const row = parent.createDiv({ cls: 'bsv-field' });
		row.createEl('label', { cls: 'bsv-field-label', text: label });
		const ta = row.createEl('textarea', { cls: 'bsv-field-textarea', placeholder });
		ta.value = value;
		ta.rows = 3;
		return ta;
	}
}

/** Pro modal: apply a saved preset (or cloned view) into any `.base` file with dry-run YAML diff preview. */
export class PresetApplyModal extends Modal {
	private readonly plugin: BasesSavedViewsPlugin;
	private readonly initialPreset: ViewPresetTemplate | null;
	private readonly initialBasePath: string | null;

	private presets: ViewPresetTemplate[] = [];
	private basePaths: string[] = [];
	private selectedPreset: ViewPresetTemplate | null = null;
	private targetBasePath = '';
	private targetViewName = '';

	private presetSelectEl: HTMLSelectElement | null = null;
	private baseSelectEl: HTMLSelectElement | null = null;
	private nameInputEl: HTMLInputElement | null = null;
	private diffPreviewEl: HTMLElement | null = null;
	private applyBtnEl: HTMLButtonElement | null = null;
	private diffSeq = 0;

	constructor(
		app: App,
		plugin: BasesSavedViewsPlugin,
		initialPreset?: ViewPresetTemplate,
		initialBasePath?: string,
	) {
		super(app);
		this.plugin = plugin;
		this.initialPreset = initialPreset ?? null;
		this.initialBasePath = initialBasePath ?? null;
	}

	onOpen(): void {
		this.modalEl.addClass('bsv-modal', 'bsv-apply-modal');
		this.setTitle(`Apply view preset (${YAML_LABEL} dry-run preview)`);
		const { contentEl } = this;
		contentEl.empty();

		this.presets = this.initialPreset
			? [this.initialPreset, ...this.plugin.settings.presets.filter((p) => p.id !== this.initialPreset!.id)]
			: [...this.plugin.settings.presets];
		this.basePaths = this.plugin.listBaseFilePaths();

		if (this.basePaths.length === 0) {
			contentEl.createDiv({ cls: 'bsv-empty', text: 'No .base files found in this vault.' });
			return;
		}
		if (this.presets.length === 0) {
			contentEl.createDiv({
				cls: 'bsv-empty',
				text: 'No saved presets yet. Save a preset from the switcher or create one first.',
			});
			return;
		}

		this.selectedPreset = this.presets[0]!;
		this.targetBasePath =
			this.initialBasePath && this.basePaths.includes(this.initialBasePath)
				? this.initialBasePath
				: this.basePaths[0]!;
		this.targetViewName = this.selectedPreset.name;

		const presetRow = contentEl.createDiv({ cls: 'bsv-field' });
		presetRow.createEl('label', { cls: 'bsv-field-label', text: 'View preset' });
		this.presetSelectEl = presetRow.createEl('select', { cls: 'bsv-field-select' });
		for (const p of this.presets) {
			const opt = this.presetSelectEl.createEl('option', { value: p.id, text: `${p.name} (${p.type})` });
			if (p.id === this.selectedPreset.id) opt.selected = true;
		}

		const baseRow = contentEl.createDiv({ cls: 'bsv-field' });
		baseRow.createEl('label', { cls: 'bsv-field-label', text: 'Target .base file' });
		this.baseSelectEl = baseRow.createEl('select', { cls: 'bsv-field-select' });
		for (const path of this.basePaths) {
			const opt = this.baseSelectEl.createEl('option', { value: path, text: path });
			if (path === this.targetBasePath) opt.selected = true;
		}

		const nameRow = contentEl.createDiv({ cls: 'bsv-field' });
		nameRow.createEl('label', { cls: 'bsv-field-label', text: 'New view name' });
		this.nameInputEl = nameRow.createEl('input', {
			type: 'text',
			cls: 'bsv-field-input',
			value: this.targetViewName,
		});

		contentEl.createDiv({ cls: 'bsv-section-label', text: `Dry-run ${YAML_LABEL} diff preview` });
		this.diffPreviewEl = contentEl.createDiv({ cls: 'bsv-diff-box' });

		const footer = contentEl.createDiv({ cls: 'bsv-modal-footer' });
		const cancelBtn = footer.createEl('button', { type: 'button', cls: 'bsv-btn', text: 'Cancel' });
		cancelBtn.addEventListener('click', () => this.close());

		this.applyBtnEl = footer.createEl('button', {
			type: 'button',
			cls: 'bsv-btn mod-cta',
			text: 'Apply to .base',
		});
		this.applyBtnEl.addEventListener('click', () => {
			if (!this.selectedPreset) return;
			void this.plugin
				.applyPresetToBaseFile(this.targetBasePath, this.selectedPreset, this.targetViewName)
				.then((ok) => {
					if (ok) this.close();
				});
		});

		this.presetSelectEl.addEventListener('change', () => {
			const id = this.presetSelectEl?.value;
			const found = this.presets.find((p) => p.id === id);
			if (found) {
				this.selectedPreset = found;
				this.targetViewName = found.name;
				if (this.nameInputEl) this.nameInputEl.value = found.name;
				void this.refreshDiff();
			}
		});
		this.baseSelectEl.addEventListener('change', () => {
			this.targetBasePath = this.baseSelectEl?.value ?? this.targetBasePath;
			void this.refreshDiff();
		});
		this.nameInputEl.addEventListener('input', () => {
			this.targetViewName = this.nameInputEl?.value ?? '';
			void this.refreshDiff();
		});

		void this.refreshDiff();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private async refreshDiff(): Promise<void> {
		if (!this.diffPreviewEl || !this.selectedPreset) return;
		const seq = ++this.diffSeq;
		const preset = this.selectedPreset;
		const targetPath = this.targetBasePath;
		const targetName = this.targetViewName;
		const content = await this.plugin.readBaseFileContent(targetPath);
		if (seq !== this.diffSeq || !this.diffPreviewEl) return;
		if (content === null) {
			this.diffPreviewEl.empty();
			this.diffPreviewEl.createDiv({ cls: 'bsv-muted', text: 'Target .base file could not be read.' });
			if (this.applyBtnEl) this.applyBtnEl.disabled = true;
			return;
		}
		const preview = injectViewIntoBaseYaml(
			content,
			preset,
			{ name: targetName },
			this.plugin.getParseYaml(),
		);
		this.diffPreviewEl.empty();
		if (!preview.ok) {
			this.diffPreviewEl.createDiv({ cls: 'bsv-error', text: preview.error ?? 'Cannot apply preset.' });
			if (this.applyBtnEl) this.applyBtnEl.disabled = true;
			return;
		}
		if (this.applyBtnEl) this.applyBtnEl.disabled = false;

		const meta = this.diffPreviewEl.createDiv({ cls: 'bsv-diff-meta' });
		meta.setText(
			`Resolved name: ${preview.resolvedName} · Line endings: ${preview.lineEnding === '\r\n' ? 'CRLF' : 'LF'} preserved`,
		);
		const pre = this.diffPreviewEl.createEl('pre', { cls: 'bsv-diff-pre' });
		for (const line of preview.diffLines) {
			const prefix = line.kind === 'add' ? '+ ' : line.kind === 'remove' ? '- ' : '  ';
			pre.createDiv({
				cls: `bsv-diff-line bsv-diff-${line.kind}`,
				text: `${prefix}${line.text}`,
			});
		}
	}
}

/** Pro modal: cross-base duplicate-view detector. */
export class DuplicateViewsModal extends Modal {
	private readonly plugin: BasesSavedViewsPlugin;

	constructor(app: App, plugin: BasesSavedViewsPlugin) {
		super(app);
		this.plugin = plugin;
	}

	onOpen(): void {
		this.modalEl.addClass('bsv-modal', 'bsv-duplicates-modal');
		this.setTitle('Duplicate views across Bases');
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createDiv({ cls: 'bsv-muted', text: 'Scanning .base files...' });
		void this.renderDuplicates();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private async renderDuplicates(): Promise<void> {
		const { contentEl } = this;
		const indexes = await this.plugin.getAllBaseIndexes();
		const allViews = indexes.flatMap((b) => b.views);
		const groups = findDuplicateViews(allViews);
		contentEl.empty();

		contentEl.createDiv({
			cls: 'bsv-status-line',
			text: `Scanned ${allViews.length} view${allViews.length === 1 ? '' : 's'} across ${indexes.length} Base file${indexes.length === 1 ? '' : 's'} · ${groups.length} duplicate group${groups.length === 1 ? '' : 's'} found`,
		});

		if (groups.length === 0) {
			contentEl.createDiv({
				cls: 'bsv-empty',
				text: 'No duplicate views detected. Every view has a unique combination of type, columns, sort, and filters.',
			});
			return;
		}

		for (const group of groups) {
			const card = contentEl.createDiv({ cls: 'bsv-dup-card' });
			card.createDiv({
				cls: 'bsv-dup-header',
				text: `${group.views.length} identical ${group.type} views · Columns: ${group.columns.join(', ') || 'default'}`,
			});
			if (group.filters.length > 0) {
				card.createDiv({ cls: 'bsv-muted', text: `Filters: ${group.filters.join(' ; ')}` });
			}
			const list = card.createDiv({ cls: 'bsv-dup-list' });
			for (const view of group.views) {
				const row = list.createDiv({ cls: 'bsv-dup-row' });
				row.createSpan({ text: `${view.basePath} # ${view.name}` });
				const btn = row.createEl('button', { type: 'button', cls: 'bsv-btn', text: 'Open' });
				btn.addEventListener('click', () => {
					this.close();
					void this.plugin.openBaseView(view);
				});
			}
		}
	}
}

/** Pro modal: Markdown or JSON view catalog export. */
export class CatalogExportModal extends Modal {
	private readonly plugin: BasesSavedViewsPlugin;
	private format: CatalogExportFormat = 'markdown';
	private allViews: BaseViewEntry[] = [];
	private previewEl: HTMLElement | null = null;

	constructor(app: App, plugin: BasesSavedViewsPlugin) {
		super(app);
		this.plugin = plugin;
	}

	onOpen(): void {
		this.modalEl.addClass('bsv-modal', 'bsv-export-modal');
		this.setTitle('Export Bases view catalog');
		const { contentEl } = this;
		contentEl.empty();

		const bar = contentEl.createDiv({ cls: 'bsv-demo-controls' });
		const mdBtn = bar.createEl('button', {
			type: 'button',
			cls: 'bsv-demo-btn is-active',
			text: `${MARKDOWN_LABEL} table`,
		});
		const jsonBtn = bar.createEl('button', {
			type: 'button',
			cls: 'bsv-demo-btn',
			text: JSON_LABEL,
		});

		this.previewEl = contentEl.createEl('pre', { cls: 'bsv-diff-pre bsv-export-preview' });

		const footer = contentEl.createDiv({ cls: 'bsv-modal-footer' });
		const cancelBtn = footer.createEl('button', { type: 'button', cls: 'bsv-btn', text: 'Cancel' });
		cancelBtn.addEventListener('click', () => this.close());

		const exportBtn = footer.createEl('button', {
			type: 'button',
			cls: 'bsv-btn mod-cta',
			text: 'Export catalog',
		});
		exportBtn.disabled = true;
		exportBtn.addEventListener('click', () => {
			void this.plugin.exportCatalog(this.format, this.allViews).then(() => this.close());
		});

		const setFormat = (fmt: CatalogExportFormat): void => {
			this.format = fmt;
			mdBtn.toggleClass('is-active', fmt === 'markdown');
			jsonBtn.toggleClass('is-active', fmt === 'json');
			this.renderPreview();
		};
		mdBtn.addEventListener('click', () => setFormat('markdown'));
		jsonBtn.addEventListener('click', () => setFormat('json'));

		void this.plugin.getAllBaseIndexes().then((indexes) => {
			this.allViews = indexes.flatMap((b) => b.views);
			exportBtn.disabled = false;
			this.renderPreview();
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private renderPreview(): void {
		if (!this.previewEl) return;
		const bookmarks = new Set(this.plugin.settings.bookmarks);
		const useFull = this.plugin.settings.embedPathStyle === 'full';
		const output =
			this.format === 'json'
				? formatCatalogJson(this.allViews, bookmarks, useFull)
				: formatCatalogMarkdown(this.allViews, bookmarks, useFull);
		this.previewEl.setText(output);
	}
}
