// Interactive What Pro adds demos running on sample .base files in memory without touching vault files.
import type { App } from 'obsidian';
import type { SponsorsManager } from './license/index';
import { showWhatProAdds, type WhatProDemoFeature, type WhatProModal } from './license/github-obsidian';
import {
	findDuplicateViews,
	injectViewIntoBaseYaml,
	parseBaseFile,
	type ViewPresetTemplate,
} from './base-parser';
import { formatCatalogJson, formatCatalogMarkdown } from './catalog-export';
import { PRO_FEATURES } from './pro-features';
import { CRLF_LABEL, JSON_LABEL, MARKDOWN_LABEL, PRO_UI, SPONSORS, YAML_LABEL } from './pro';

export const SAMPLE_BASE_YAML = [
	'# Project tracker views (comments and CRLF preserved)',
	'filters:',
	'  and:',
	'    - file.inFolder("Projects")',
	'views:',
	'  - type: table',
	'    name: Active projects',
	'    filters:',
	'      and:',
	'        - status != "done"',
	'    order:',
	'      - file.name',
	'      - status',
	'      - priority',
	'    sort:',
	'      - property: priority',
	'        direction: DESC',
	'  - type: cards',
	'    name: Release board',
	'    order:',
	'      - file.name',
	'      - status',
	'      - due',
].join('\r\n') + '\r\n';

export const SAMPLE_SECOND_BASE_YAML = [
	'views:',
	'  - type: table',
	'    name: Open work',
	'    filters:',
	'      and:',
	'        - status != "done"',
	'    order:',
	'      - file.name',
	'      - status',
	'      - priority',
	'    sort:',
	'      - property: priority',
	'        direction: DESC',
].join('\n') + '\n';

export const SAMPLE_PRESETS: readonly ViewPresetTemplate[] = [
	{
		id: 'demo-high-priority',
		name: 'High priority triage',
		type: 'table',
		columns: ['file.name', 'priority', 'owner', 'due'],
		sort: [{ property: 'priority', direction: 'DESC' }],
		filters: ['priority >= 3', 'status != "done"'],
		groupBy: null,
		limit: 25,
	},
	{
		id: 'demo-review-cards',
		name: 'Review cards',
		type: 'cards',
		columns: ['file.name', 'status', 'reviewer'],
		sort: [{ property: 'due', direction: 'ASC' }],
		filters: ['status == "review"'],
		groupBy: 'status (ASC)',
		limit: null,
	},
];

function renderPresetDemo(el: HTMLElement): void {
	el.createEl('p', {
		cls: 'pf-whatpro-demo-label',
		text: `Select a preset to preview the atomic ${YAML_LABEL} diff (comments and ${CRLF_LABEL} preserved):`,
	});
	const bar = el.createDiv({ cls: 'bsv-demo-controls' });
	const code = el.createEl('pre', { cls: 'pf-whatpro-demo-text' }).createEl('code');
	const buttons: HTMLButtonElement[] = [];

	const showPreset = (index: number): void => {
		const preset = SAMPLE_PRESETS[index] ?? SAMPLE_PRESETS[0]!;
		buttons.forEach((btn, i) => btn.toggleClass('is-active', i === index));
		const res = injectViewIntoBaseYaml(SAMPLE_BASE_YAML, preset);
		const diffText = res.diffLines
			.map((line) => {
				const prefix = line.kind === 'add' ? '+ ' : line.kind === 'remove' ? '- ' : '  ';
				return `${prefix}${line.text}`;
			})
			.join('\n');
		code.setText(
			`Line ending: ${res.lineEnding === '\r\n' ? CRLF_LABEL : 'LF'} preserved | New view: ${res.resolvedName}\n${diffText}`,
		);
	};

	SAMPLE_PRESETS.forEach((preset, idx) => {
		const btn = bar.createEl('button', {
			type: 'button',
			cls: 'bsv-demo-btn',
			text: preset.name,
		});
		buttons.push(btn);
		btn.addEventListener('click', () => showPreset(idx));
	});
	showPreset(0);
}

function renderDuplicateDemo(el: HTMLElement): void {
	el.createEl('p', {
		cls: 'pf-whatpro-demo-label',
		text: 'Structural duplicate check across two sample .base files:',
	});
	const code = el.createEl('pre', { cls: 'pf-whatpro-demo-text' }).createEl('code');
	const first = parseBaseFile('Work/Projects.base', SAMPLE_BASE_YAML);
	const second = parseBaseFile('Team/Backlog.base', SAMPLE_SECOND_BASE_YAML);
	const groups = findDuplicateViews([...first.views, ...second.views]);
	if (groups.length === 0) {
		code.setText('No duplicate views found.');
		return;
	}
	const lines = groups.map((g, i) => {
		const list = g.views.map((v) => `  - ${v.basePath}#${v.name}`).join('\n');
		return `Group ${i + 1} (${g.type}, ${g.views.length} views, cols: ${g.columns.join(', ')}):\n${list}`;
	});
	code.setText(lines.join('\n\n'));
}

function renderCatalogDemo(el: HTMLElement): void {
	el.createEl('p', {
		cls: 'pf-whatpro-demo-label',
		text: `Preview ${MARKDOWN_LABEL} and ${JSON_LABEL} catalog output for the sample vault:`,
	});
	const bar = el.createDiv({ cls: 'bsv-demo-controls' });
	const code = el.createEl('pre', { cls: 'pf-whatpro-demo-text' }).createEl('code');
	const first = parseBaseFile('Work/Projects.base', SAMPLE_BASE_YAML);
	const second = parseBaseFile('Team/Backlog.base', SAMPLE_SECOND_BASE_YAML);
	const allViews = [...first.views, ...second.views];
	const bookmarks = new Set<string>(['Work/Projects.base#Active projects']);

	const mdBtn = bar.createEl('button', {
		type: 'button',
		cls: 'bsv-demo-btn is-active',
		text: MARKDOWN_LABEL,
	});
	const jsonBtn = bar.createEl('button', {
		type: 'button',
		cls: 'bsv-demo-btn',
		text: JSON_LABEL,
	});

	const show = (fmt: 'md' | 'json'): void => {
		mdBtn.toggleClass('is-active', fmt === 'md');
		jsonBtn.toggleClass('is-active', fmt === 'json');
		code.setText(
			fmt === 'md'
				? formatCatalogMarkdown(allViews, bookmarks).trimEnd()
				: formatCatalogJson(allViews, bookmarks).trimEnd(),
		);
	};
	mdBtn.addEventListener('click', () => show('md'));
	jsonBtn.addEventListener('click', () => show('json'));
	show('md');
}

const DEMOS: Record<string, (el: HTMLElement) => void> = {
	'view-presets': renderPresetDemo,
	'duplicate-detector': renderDuplicateDemo,
	'catalog-export': renderCatalogDemo,
};

export function whatProFeatures(): WhatProDemoFeature[] {
	return PRO_FEATURES.map((f) => ({
		...f,
		demo: DEMOS[f.id] ?? ((el: HTMLElement) => void el.createEl('p', { text: f.line })),
	}));
}

export function openWhatPro(
	app: App,
	pro: SponsorsManager | null,
	pluginId: string,
	pluginName: string,
): WhatProModal {
	return showWhatProAdds(
		app,
		pro,
		{ pluginId, pluginName, features: whatProFeatures(), priceText: PRO_UI.priceText },
		SPONSORS,
	);
}
