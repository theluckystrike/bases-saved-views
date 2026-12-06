import { describe, expect, it } from 'vitest';
import {
	buildBaseEmbedLink,
	canApplyUndo,
	findDuplicateViews,
	injectViewIntoBaseYaml,
	makeBookmarkKey,
	parseBaseFile,
	rankViews,
	viewToPreset,
	type UndoRecord,
	type ViewPresetTemplate,
} from '../src/base-parser';
import {
	buildExportFilePath,
	formatCatalogJson,
	formatCatalogMarkdown,
} from '../src/catalog-export';

const SAMPLE_BASE_LF = [
	'# Top comment preserved',
	'filters:',
	'  and:',
	'    - file.inFolder("Projects")',
	'views:',
	'  - type: table',
	'    name: Active work',
	'    filters:',
	'      and:',
	'        - status != "done"',
	'        - priority >= 2',
	'    order:',
	'      - file.name',
	'      - status',
	'      - priority',
	'    sort:',
	'      - property: priority',
	'        direction: DESC',
	'      - property: due',
	'        direction: ASC',
	'    groupBy:',
	'      property: status',
	'      direction: ASC',
	'    limit: 50',
	'  - type: cards',
	'    name: Release board',
	'    order:',
	'      - file.name',
	'      - due',
	'# Trailing section comment',
	'formulas:',
	'  daysLeft: "date(due) - today()"',
].join('\n') + '\n';

const SAMPLE_BASE_CRLF = SAMPLE_BASE_LF.replace(/\n/g, '\r\n');

describe('parseBaseFile', () => {
	it('extracts named views, columns, sort rules, filters, groupBy, and limit', () => {
		const idx = parseBaseFile('Work/Projects.base', SAMPLE_BASE_LF);
		expect(idx.baseName).toBe('Projects');
		expect(idx.baseFilters).toEqual(['file.inFolder("Projects")']);
		expect(idx.views).toHaveLength(2);

		const active = idx.views[0]!;
		expect(active.name).toBe('Active work');
		expect(active.type).toBe('table');
		expect(active.columns).toEqual(['file.name', 'status', 'priority']);
		expect(active.sort).toEqual([
			{ property: 'priority', direction: 'DESC' },
			{ property: 'due', direction: 'ASC' },
		]);
		expect(active.viewFilters).toEqual(['status != "done"', 'priority >= 2']);
		expect(active.groupBy).toBe('status (ASC)');
		expect(active.limit).toBe(50);

		const cards = idx.views[1]!;
		expect(cards.name).toBe('Release board');
		expect(cards.type).toBe('cards');
		expect(cards.columns).toEqual(['file.name', 'due']);
	});

	it('falls back cleanly and records warning when injected parseYaml throws', () => {
		const idx = parseBaseFile('Broken.base', SAMPLE_BASE_LF, () => {
			throw new Error('bad yaml');
		});
		expect(idx.parseWarning).toBe('bad yaml');
		expect(idx.views).toHaveLength(2);
	});
});

describe('rankViews fuzzy search', () => {
	const idxA = parseBaseFile('Work/Projects.base', SAMPLE_BASE_LF);
	const idxB = parseBaseFile(
		'Personal/Books.base',
		[
			'views:',
			'  - type: list',
			'    name: Active reading',
			'    order:',
			'      - file.name',
			'      - author',
		].join('\n'),
	);
	const all = [...idxA.views, ...idxB.views];

	it('prioritizes bookmarked views when query is empty', () => {
		const favKey = makeBookmarkKey('Personal/Books.base', 'Active reading');
		const ranked = rankViews(all, '', new Set([favKey]));
		expect(ranked[0]!.view.name).toBe('Active reading');
		expect(ranked[0]!.bookmarked).toBe(true);
	});

	it('filters to favoritesOnly when requested', () => {
		const favKey = makeBookmarkKey('Work/Projects.base', 'Release board');
		const ranked = rankViews(all, '', new Set([favKey]), { favoritesOnly: true });
		expect(ranked.map((r) => r.view.name)).toEqual(['Release board']);
	});

	it('ranks exact > prefix > word-boundary > substring > subsequence strictly', () => {
		const synthetic = parseBaseFile(
			'Ranking.base',
			[
				'views:',
				'  - type: table',
				'    name: t_r_i_a_g_e',
				'  - type: table',
				'    name: mytriagelist',
				'  - type: table',
				'    name: Sprint triage',
				'  - type: table',
				'    name: triage-backlog-long-view-name-here',
				'  - type: table',
				'    name: triage',
			].join('\n'),
		).views;
		const ranked = rankViews(synthetic, 'triage', new Set());
		expect(ranked.map((r) => r.view.name)).toEqual([
			'triage',
			'triage-backlog-long-view-name-here',
			'Sprint triage',
			'mytriagelist',
			't_r_i_a_g_e',
		]);
	});

	it('preserves structured or/not filters when cloning a view and injecting into YAML', () => {
		const yamlWithOrNot = [
			'views:',
			'  - type: table',
			'    name: Complex filter',
		].join('\n') + '\n';
		const parsed = parseBaseFile('Complex.base', yamlWithOrNot, () => ({
			views: [
				{
					type: 'table',
					name: 'Complex filter',
					filters: {
						or: ['status == "draft"', { not: ['archived == true'] }],
					},
					order: ['file.name', 'status'],
				},
			],
		}));
		const preset = viewToPreset(parsed.views[0]!, 'Cloned complex');
		const injected = injectViewIntoBaseYaml(yamlWithOrNot, preset);
		expect(injected.ok).toBe(true);
		expect(injected.after).toContain('or:');
		expect(injected.after).toContain('not:');
		expect(injected.after).not.toContain('OR(');
		expect(injected.after).not.toContain('NOT(');
	});

	it('matches on column names, groupBy properties, and view types', () => {
		const byCol = rankViews(all, 'author', new Set());
		expect(byCol.map((r) => r.view.name)).toEqual(['Active reading']);
		const byType = rankViews(all, 'cards', new Set());
		expect(byType.map((r) => r.view.name)).toEqual(['Release board']);

		const groupedOnly = parseBaseFile(
			'Grouped.base',
			'\ufeffviews:\n  - type: table\n    name: Team board\n    groupBy:\n      property: department\n      direction: ASC\n',
		);
		expect(groupedOnly.views).toHaveLength(1);
		const byGroup = rankViews(groupedOnly.views, 'department', new Set());
		expect(byGroup.map((r) => r.view.name)).toEqual(['Team board']);
	});
});

describe('buildBaseEmbedLink', () => {
	it('uses shortest unique path and disambiguates duplicate basenames', () => {
		expect(
			buildBaseEmbedLink('Work/Projects.base', 'Active work', ['Work/Projects.base', 'Books.base']),
		).toBe('![[Projects.base#Active work]]');
		expect(
			buildBaseEmbedLink('Work/Projects.base', 'Active work', [
				'Work/Projects.base',
				'Work/Projects.base',
			]),
		).toBe('![[Projects.base#Active work]]');
		expect(
			buildBaseEmbedLink('Work/Projects.base', 'Active work', [
				'Work/Projects.base',
				'Archive/Projects.base',
			]),
		).toBe('![[Work/Projects.base#Active work]]');
		expect(
			buildBaseEmbedLink('Work/Projects.base', 'Active work', ['Work/Projects.base'], true),
		).toBe('![[Work/Projects.base#Active work]]');
	});
});

describe('injectViewIntoBaseYaml', () => {
	const preset: ViewPresetTemplate = {
		id: 'preset-triage',
		name: 'Triage queue',
		type: 'table',
		columns: ['file.name', 'priority', 'owner'],
		sort: [{ property: 'priority', direction: 'DESC' }],
		filters: ['priority >= 3'],
		groupBy: null,
		limit: 20,
	};

	it('inserts before trailing top-level keys while preserving comments and CRLF', () => {
		const res = injectViewIntoBaseYaml(SAMPLE_BASE_CRLF, preset);
		expect(res.ok).toBe(true);
		expect(res.lineEnding).toBe('\r\n');
		expect(res.after).toContain('# Top comment preserved\r\n');
		expect(res.after).toContain('# Trailing section comment\r\nformulas:\r\n');
		expect(res.after.indexOf('name: Triage queue')).toBeLessThan(res.after.indexOf('formulas:'));
		// Every newline must be CRLF
		expect(res.after.replace(/\r\n/g, '')).not.toContain('\n');
		expect(res.diffLines.some((d) => d.kind === 'add' && d.text.includes('Triage queue'))).toBe(true);

		// Re-parsing yields 3 views
		const reparsed = parseBaseFile('Work/Projects.base', res.after);
		expect(reparsed.views.map((v) => v.name)).toEqual([
			'Active work',
			'Release board',
			'Triage queue',
		]);
	});

	it('auto-suffixes duplicate view names and rejects when autoSuffix is false', () => {
		const suffixed = injectViewIntoBaseYaml(SAMPLE_BASE_LF, preset, { name: 'Active work' });
		expect(suffixed.ok).toBe(true);
		expect(suffixed.resolvedName).toBe('Active work (2)');

		const rejected = injectViewIntoBaseYaml(SAMPLE_BASE_LF, preset, {
			name: 'Active work',
			autoSuffix: false,
		});
		expect(rejected.ok).toBe(false);
		expect(rejected.error).toContain('already exists');
	});

	it('handles inline empty views: [] and missing views section', () => {
		const emptyInline = '# header\nviews: []\n';
		const r1 = injectViewIntoBaseYaml(emptyInline, preset);
		expect(r1.ok).toBe(true);
		expect(r1.after).toContain('# header\nviews:\n  - type: table');

		const noViews = 'filters:\n  and:\n    - status != "archived"\n';
		const r2 = injectViewIntoBaseYaml(noViews, preset);
		expect(r2.ok).toBe(true);
		expect(parseBaseFile('New.base', r2.after).views).toHaveLength(1);
	});
});

describe('duplicate detector, undo safety, and catalog export', () => {
	it('detects structural duplicate views across different .base files', () => {
		const a = parseBaseFile('Work/Projects.base', SAMPLE_BASE_LF);
		const b = parseBaseFile(
			'Team/Mirror.base',
			[
				'views:',
				'  - type: cards',
				'    name: Ship list',
				'    order:',
				'      - file.name',
				'      - due',
			].join('\n'),
		);
		const groups = findDuplicateViews([...a.views, ...b.views]);
		expect(groups).toHaveLength(1);
		expect(groups[0]!.views.map((v) => `${v.basePath}#${v.name}`)).toEqual([
			'Team/Mirror.base#Ship list',
			'Work/Projects.base#Release board',
		]);

		const preset = viewToPreset(a.views[0]!, 'Cloned');
		expect(preset.columns).toEqual(['file.name', 'status', 'priority']);
	});

	it('blocks undo if file was modified after injection', () => {
		const rec: UndoRecord = {
			basePath: 'Work/Projects.base',
			viewName: 'Triage queue',
			beforeContent: 'before',
			afterContent: 'after',
			timestamp: 1,
		};
		expect(canApplyUndo('after', rec)).toEqual({ ok: true, reason: null });
		expect(canApplyUndo('manually edited', rec).ok).toBe(false);
		expect(canApplyUndo('after', null).ok).toBe(false);
	});

	it('exports Markdown and JSON view catalogs cleanly', () => {
		const idx = parseBaseFile('Work/Projects.base', SAMPLE_BASE_LF);
		const bookmarks = new Set([makeBookmarkKey('Work/Projects.base', 'Active work')]);
		const md = formatCatalogMarkdown(idx.views, bookmarks);
		expect(md).toContain('# Bases View Catalog');
		expect(md).toContain('![[Projects.base#Active work]]');
		expect(md).toContain('| Yes | Work/Projects.base | Active work |');

		const json = JSON.parse(formatCatalogJson(idx.views, bookmarks)) as {
			totalViews: number;
			views: { name: string; bookmarked: boolean; embed: string }[];
		};
		expect(json.totalViews).toBe(2);
		expect(json.views[0]!.bookmarked).toBe(true);
		expect(json.views[0]!.embed).toBe('![[Projects.base#Active work]]');

		expect(buildExportFilePath('Bases Exports', 'markdown', new Date('2026-11-27T00:00:00Z'))).toBe(
			'Bases Exports/bases-view-catalog-2026-11-27.md',
		);
		expect(buildExportFilePath('/Exports/', 'json', new Date('2026-11-27T00:00:00Z'))).toBe(
			'Exports/bases-view-catalog-2026-11-27.json',
		);
	});
});
