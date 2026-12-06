// Pure-TS .base YAML view parser, fuzzy view ranker, embed builder, duplicate detector,
// comment/CRLF-preserving preset injector, diff previewer, and safe undo checker.

export type BaseSortDirection = 'ASC' | 'DESC';

export interface BaseSortRule {
	property: string;
	direction: BaseSortDirection;
}

export interface BaseViewEntry {
	id: string;
	bookmarkKey: string;
	basePath: string;
	baseName: string;
	viewIndex: number;
	name: string;
	type: string;
	columns: string[];
	sort: BaseSortRule[];
	viewFilters: string[];
	rawFilters?: unknown;
	baseFilters: string[];
	groupBy: string | null;
	limit: number | null;
	startLine: number;
	endLine: number;
}

export interface BaseFileIndex {
	path: string;
	baseName: string;
	baseFilters: string[];
	views: BaseViewEntry[];
	parseWarning: string | null;
}

export interface ViewPresetTemplate {
	id: string;
	name: string;
	type: string;
	columns: string[];
	sort: BaseSortRule[];
	filters: string[];
	rawFilters?: unknown;
	groupBy: string | null;
	limit: number | null;
}

export interface RankedView {
	view: BaseViewEntry;
	score: number;
	bookmarked: boolean;
}

export interface DuplicateViewGroup {
	signature: string;
	type: string;
	columns: string[];
	sort: BaseSortRule[];
	filters: string[];
	views: BaseViewEntry[];
}

export interface InjectViewOptions {
	/** Target view name in the .base file. */
	name?: string;
	/** Automatically suffix colliding names with " (2)", " (3)", etc. Defaults to true. */
	autoSuffix?: boolean;
}

export interface InjectViewResult {
	ok: boolean;
	error: string | null;
	resolvedName: string;
	before: string;
	after: string;
	lineEnding: '\r\n' | '\n';
	indent: string;
	diffLines: DiffLine[];
}

export interface DiffLine {
	kind: 'context' | 'add' | 'remove';
	lineNumber: number;
	text: string;
}

export interface UndoRecord {
	basePath: string;
	viewName: string;
	beforeContent: string;
	afterContent: string;
	timestamp: number;
}

export type ParseYamlFn = (yaml: string) => unknown;

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Extracts the basename without the `.base` extension. */
export function baseNameFromPath(path: string): string {
	const clean = path.replace(/\\/g, '/');
	const slash = clean.lastIndexOf('/');
	const file = slash >= 0 ? clean.slice(slash + 1) : clean;
	return file.toLowerCase().endsWith('.base') ? file.slice(0, -5) : file;
}

/** Stable bookmark key for a named view inside a `.base` file. */
export function makeBookmarkKey(basePath: string, viewName: string): string {
	return `${basePath}#${viewName}`;
}

/** Flattens a Bases `filters` YAML node (string, list, or `{ and / or / not }`) into readable expressions. */
export function summarizeFilters(node: unknown, depth = 0): string[] {
	if (depth > 8 || node === null || node === undefined) return [];
	if (typeof node === 'string') {
		const trimmed = node.trim();
		return trimmed ? [trimmed] : [];
	}
	if (typeof node === 'number' || typeof node === 'boolean') {
		return [String(node)];
	}
	if (Array.isArray(node)) {
		const out: string[] = [];
		for (const item of node) {
			out.push(...summarizeFilters(item, depth + 1));
		}
		return out;
	}
	if (isRecord(node)) {
		const out: string[] = [];
		for (const [key, val] of Object.entries(node)) {
			const lower = key.toLowerCase();
			const children = summarizeFilters(val, depth + 1);
			if (lower === 'and') {
				out.push(...children);
			} else if (lower === 'or') {
				if (children.length > 0) out.push(`OR(${children.join(' | ')})`);
			} else if (lower === 'not') {
				for (const c of children) out.push(`NOT(${c})`);
			} else if (children.length > 0) {
				out.push(`${key}: ${children.join(', ')}`);
			}
		}
		return out;
	}
	return [];
}

function parseSortRules(raw: unknown): BaseSortRule[] {
	if (!Array.isArray(raw)) return [];
	const rules: BaseSortRule[] = [];
	for (const item of raw) {
		if (typeof item === 'string') {
			const trimmed = item.trim();
			if (trimmed) rules.push({ property: trimmed, direction: 'ASC' });
			continue;
		}
		if (!isRecord(item)) continue;
		const prop =
			typeof item.property === 'string'
				? item.property.trim()
				: typeof item.column === 'string'
					? item.column.trim()
					: '';
		if (!prop) continue;
		const dirRaw = typeof item.direction === 'string' ? item.direction.trim().toUpperCase() : 'ASC';
		const direction: BaseSortDirection = dirRaw === 'DESC' ? 'DESC' : 'ASC';
		rules.push({ property: prop, direction });
	}
	return rules;
}

function parseGroupBy(raw: unknown): string | null {
	if (typeof raw === 'string') {
		const trimmed = raw.trim();
		return trimmed || null;
	}
	if (isRecord(raw)) {
		const prop = typeof raw.property === 'string' ? raw.property.trim() : '';
		if (!prop) return null;
		const dir = typeof raw.direction === 'string' && raw.direction.trim() ? ` (${raw.direction.trim().toUpperCase()})` : '';
		return `${prop}${dir}`;
	}
	return null;
}

function parseColumns(raw: unknown): string[] {
	if (!Array.isArray(raw)) return [];
	const out: string[] = [];
	for (const item of raw) {
		if (typeof item === 'string' && item.trim()) {
			out.push(item.trim());
		}
	}
	return out;
}

function parseLimit(raw: unknown): number | null {
	if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return Math.round(raw);
	if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) {
		const n = Number(raw.trim());
		return Number.isFinite(n) && n > 0 ? n : null;
	}
	return null;
}

/** Strips outer matching single or double quotes from a YAML scalar. */
function unquoteYamlScalar(raw: string): string {
	const trimmed = raw.trim();
	if (trimmed.length >= 2) {
		if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
			return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
		}
		if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
			return trimmed.slice(1, -1).replace(/''/g, "'");
		}
	}
	return trimmed;
}

/** Removes inline `# comment` outside quotes. */
function stripInlineComment(line: string): string {
	let inSingle = false;
	let inDouble = false;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		if (ch === "'" && !inDouble) {
			inSingle = !inSingle;
		} else if (ch === '"' && !inSingle && line[i - 1] !== '\\') {
			inDouble = !inDouble;
		} else if (ch === '#' && !inSingle && !inDouble) {
			if (i === 0 || line[i - 1] === ' ' || line[i - 1] === '\t') {
				return line.slice(0, i).trimEnd();
			}
		}
	}
	return line.trimEnd();
}

function indentWidth(line: string): number {
	let count = 0;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		if (ch === ' ') count += 1;
		else if (ch === '\t') count += 2;
		else break;
	}
	return count;
}

interface ViewLineSpan {
	startLine: number;
	endLine: number;
}

/** Finds the 0-based line spans for each sequence item inside top-level `views:`. */
export function locateViewSpans(content: string): {
	viewsKeyLine: number;
	viewsSectionEndLine: number;
	isEmptyInline: boolean;
	itemIndent: string | null;
	spans: ViewLineSpan[];
} {
	const lines = content.replace(/^\ufeff/, '').split(/\r?\n/);
	let viewsKeyLine = -1;
	let isEmptyInline = false;

	for (let i = 0; i < lines.length; i++) {
		const stripped = stripInlineComment(lines[i] ?? '');
		if (/^views\s*:\s*(\[\s*\])?\s*$/.test(stripped)) {
			viewsKeyLine = i;
			isEmptyInline = /\[\s*\]\s*$/.test(stripped);
			break;
		}
	}

	if (viewsKeyLine < 0) {
		return {
			viewsKeyLine: -1,
			viewsSectionEndLine: lines.length - 1,
			isEmptyInline: false,
			itemIndent: null,
			spans: [],
		};
	}

	let sectionEnd = lines.length - 1;
	for (let i = viewsKeyLine + 1; i < lines.length; i++) {
		const line = lines[i] ?? '';
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith('#')) continue;
		if (indentWidth(line) === 0 && /^[A-Za-z0-9_-]+\s*:/.test(trimmed)) {
			sectionEnd = i - 1;
			break;
		}
	}

	// Trim trailing blank lines/comments only when locating the last item end, keeping sectionEnd accurate.
	let lastContentInSection = viewsKeyLine;
	for (let i = sectionEnd; i > viewsKeyLine; i--) {
		const trimmed = (lines[i] ?? '').trim();
		if (trimmed && !trimmed.startsWith('#')) {
			lastContentInSection = i;
			break;
		}
	}

	const spans: ViewLineSpan[] = [];
	let itemIndentWidth = -1;
	let itemIndent: string | null = null;

	for (let i = viewsKeyLine + 1; i <= sectionEnd; i++) {
		const line = lines[i] ?? '';
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith('#')) continue;
		const match = /^([ \t]*)-\s+(.*)$/.exec(line);
		if (!match) continue;
		const w = indentWidth(line);
		if (itemIndentWidth < 0) {
			itemIndentWidth = w;
			itemIndent = match[1] ?? '  ';
		}
		if (w === itemIndentWidth) {
			if (spans.length > 0) {
				spans[spans.length - 1]!.endLine = i - 1;
			}
			spans.push({ startLine: i, endLine: lastContentInSection });
		}
	}

	if (spans.length > 0) {
		spans[spans.length - 1]!.endLine = lastContentInSection;
	}

	return {
		viewsKeyLine,
		viewsSectionEndLine: lastContentInSection,
		isEmptyInline,
		itemIndent,
		spans,
	};
}

/**
 * Fallback pure-TS parser for `.base` YAML files when Obsidian's `parseYaml` is not injected
 * (e.g. unit tests or standalone pure-TS evaluation). Handles standard `.base` structures:
 * top-level `filters:`, `views:` items with `type`, `name`, `order`, `sort`, `filters`, `groupBy`, `limit`.
 */
export function fallbackParseBaseYaml(content: string): Record<string, unknown> {
	const lines = content.replace(/^\ufeff/, '').split(/\r?\n/);
	const result: Record<string, unknown> = {};
	const baseFilters: string[] = [];

	// Scan top-level `filters:` block
	for (let i = 0; i < lines.length; i++) {
		const raw = stripInlineComment(lines[i] ?? '');
		if (/^filters\s*:/.test(raw)) {
			const inline = raw.replace(/^filters\s*:/, '').trim();
			if (inline && inline !== '[]' && inline !== '{}') {
				baseFilters.push(unquoteYamlScalar(inline));
			}
			for (let j = i + 1; j < lines.length; j++) {
				const l = lines[j] ?? '';
				const t = stripInlineComment(l).trim();
				if (!t || t.startsWith('#')) continue;
				if (indentWidth(l) === 0) break;
				const itemMatch = /^-\s+(.+)$/.exec(t);
				if (itemMatch?.[1]) {
					baseFilters.push(unquoteYamlScalar(itemMatch[1]));
				}
			}
			break;
		}
	}
	if (baseFilters.length > 0) {
		result.filters = { and: baseFilters };
	}

	const { spans } = locateViewSpans(content);
	const views: Record<string, unknown>[] = [];

	for (const span of spans) {
		const view: Record<string, unknown> = {};
		const order: string[] = [];
		const sort: BaseSortRule[] = [];
		const filters: string[] = [];
		let activeSection: 'none' | 'order' | 'sort' | 'filters' | 'groupBy' = 'none';
		let activeSectionIndent = 0;
		let pendingSort: Partial<BaseSortRule> | null = null;

		const flushSort = (): void => {
			if (pendingSort?.property) {
				sort.push({
					property: pendingSort.property,
					direction: pendingSort.direction ?? 'ASC',
				});
			}
			pendingSort = null;
		};

		for (let i = span.startLine; i <= span.endLine; i++) {
			const rawLine = lines[i] ?? '';
			const stripped = stripInlineComment(rawLine);
			const trimmed = stripped.trim();
			if (!trimmed || trimmed.startsWith('#')) continue;

			const w = indentWidth(rawLine);
			let effective = trimmed;
			if (i === span.startLine && effective.startsWith('-')) {
				effective = effective.slice(1).trim();
			}

			if (activeSection !== 'none' && w <= activeSectionIndent && i > span.startLine) {
				flushSort();
				activeSection = 'none';
			}

			if (activeSection === 'order') {
				const m = /^-\s+(.+)$/.exec(effective);
				if (m?.[1]) {
					order.push(unquoteYamlScalar(m[1]));
					continue;
				}
			} else if (activeSection === 'filters') {
				const m = /^-\s+(.+)$/.exec(effective);
				if (m?.[1]) {
					filters.push(unquoteYamlScalar(m[1]));
					continue;
				}
				if (/^(and|or|not)\s*:\s*$/.test(effective)) {
					continue;
				}
			} else if (activeSection === 'sort') {
				const propDash = /^-\s+property\s*:\s*(.+)$/.exec(effective);
				if (propDash?.[1]) {
					flushSort();
					pendingSort = { property: unquoteYamlScalar(propDash[1]), direction: 'ASC' };
					continue;
				}
				const colDash = /^-\s+column\s*:\s*(.+)$/.exec(effective);
				if (colDash?.[1]) {
					flushSort();
					pendingSort = { property: unquoteYamlScalar(colDash[1]), direction: 'ASC' };
					continue;
				}
				const dirLine = /^direction\s*:\s*(.+)$/.exec(effective);
				if (dirLine?.[1] && pendingSort) {
					const dir = unquoteYamlScalar(dirLine[1]).toUpperCase();
					pendingSort.direction = dir === 'DESC' ? 'DESC' : 'ASC';
					continue;
				}
				const plainDash = /^-\s+(.+)$/.exec(effective);
				if (plainDash?.[1]) {
					flushSort();
					sort.push({ property: unquoteYamlScalar(plainDash[1]), direction: 'ASC' });
					continue;
				}
			} else if (activeSection === 'groupBy') {
				const propLine = /^property\s*:\s*(.+)$/.exec(effective);
				if (propLine?.[1]) {
					const current = isRecord(view.groupBy) ? view.groupBy : {};
					current.property = unquoteYamlScalar(propLine[1]);
					view.groupBy = current;
					continue;
				}
				const dirLine = /^direction\s*:\s*(.+)$/.exec(effective);
				if (dirLine?.[1]) {
					const current = isRecord(view.groupBy) ? view.groupBy : {};
					current.direction = unquoteYamlScalar(dirLine[1]);
					view.groupBy = current;
					continue;
				}
			}

			const kv = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(effective);
			if (!kv) continue;
			const key = kv[1] ?? '';
			const val = (kv[2] ?? '').trim();
			const keyIndent = i === span.startLine ? w + 2 : w;

			if (key === 'name' || key === 'type') {
				view[key] = unquoteYamlScalar(val);
			} else if (key === 'limit') {
				view.limit = parseLimit(unquoteYamlScalar(val));
			} else if (key === 'order') {
				if (val.startsWith('[') && val.endsWith(']')) {
					const inner = val.slice(1, -1).trim();
					if (inner) {
						for (const part of inner.split(',')) {
							const item = unquoteYamlScalar(part);
							if (item) order.push(item);
						}
					}
				} else {
					activeSection = 'order';
					activeSectionIndent = keyIndent;
				}
			} else if (key === 'sort') {
				activeSection = 'sort';
				activeSectionIndent = keyIndent;
			} else if (key === 'filters') {
				if (val && val !== '[]' && val !== '{}') {
					filters.push(unquoteYamlScalar(val));
				} else {
					activeSection = 'filters';
					activeSectionIndent = keyIndent;
				}
			} else if (key === 'groupBy') {
				if (val) {
					view.groupBy = unquoteYamlScalar(val);
				} else {
					activeSection = 'groupBy';
					activeSectionIndent = keyIndent;
				}
			}
		}

		flushSort();
		if (order.length > 0) view.order = order;
		if (sort.length > 0) view.sort = sort;
		if (filters.length > 0) view.filters = { and: filters };
		views.push(view);
	}

	result.views = views;
	return result;
}

/** Parses a `.base` file into a structured `BaseFileIndex` with all named views. */
export function parseBaseFile(
	basePath: string,
	content: string,
	parseYamlFn?: ParseYamlFn,
): BaseFileIndex {
	const baseName = baseNameFromPath(basePath);
	let parsed: unknown = null;
	let parseWarning: string | null = null;

	if (parseYamlFn) {
		try {
			parsed = parseYamlFn(content);
		} catch (err) {
			parseWarning = err instanceof Error ? err.message : 'Invalid YAML in .base file';
			parsed = fallbackParseBaseYaml(content);
		}
	} else {
		parsed = fallbackParseBaseYaml(content);
	}

	const root = isRecord(parsed) ? parsed : {};
	const baseFilters = summarizeFilters(root.filters);
	const rawViews: unknown[] = Array.isArray(root.views) ? root.views : [];
	const { spans } = locateViewSpans(content);
	const views: BaseViewEntry[] = [];

	for (let idx = 0; idx < rawViews.length; idx++) {
		const raw: unknown = rawViews[idx];
		if (!isRecord(raw)) continue;
		const type = typeof raw.type === 'string' && raw.type.trim() ? raw.type.trim() : 'table';
		const rawName = typeof raw.name === 'string' ? raw.name.trim() : '';
		const name = rawName || `${type} ${idx + 1}`;
		const span = spans[idx] ?? { startLine: 0, endLine: 0 };

		views.push({
			id: `${basePath}::${idx}::${name}`,
			bookmarkKey: makeBookmarkKey(basePath, name),
			basePath,
			baseName,
			viewIndex: idx,
			name,
			type,
			columns: parseColumns(raw.order),
			sort: parseSortRules(raw.sort),
			viewFilters: summarizeFilters(raw.filters),
			rawFilters: raw.filters !== undefined ? raw.filters : undefined,
			baseFilters,
			groupBy: parseGroupBy(raw.groupBy),
			limit: parseLimit(raw.limit),
			startLine: span.startLine,
			endLine: span.endLine,
		});
	}

	return {
		path: basePath,
		baseName,
		baseFilters,
		views,
		parseWarning,
	};
}

/**
 * Builds an Obsidian Bases embed link `![[File.base#View]]`.
 * Uses shortest unambiguous `.base` filename unless `useFullPath` is true or another `.base`
 * file in `allBasePaths` shares the same filename.
 */
export function buildBaseEmbedLink(
	basePath: string,
	viewName: string,
	allBasePaths: readonly string[] = [],
	useFullPath = false,
): string {
	const cleanPath = basePath.replace(/\\/g, '/').replace(/^\/+/, '');
	const fileName = cleanPath.includes('/') ? cleanPath.slice(cleanPath.lastIndexOf('/') + 1) : cleanPath;
	const lowerFile = fileName.toLowerCase();

	let ambiguous = false;
	if (!useFullPath && allBasePaths.length > 1) {
		const distinctPaths = new Set<string>();
		for (const other of allBasePaths) {
			const norm = other.replace(/\\/g, '/').replace(/^\/+/, '');
			const otherFile = norm.includes('/') ? norm.slice(norm.lastIndexOf('/') + 1) : norm;
			if (otherFile.toLowerCase() === lowerFile) {
				distinctPaths.add(norm.toLowerCase());
				if (distinctPaths.size > 1) {
					ambiguous = true;
					break;
				}
			}
		}
	}

	const target = useFullPath || ambiguous ? cleanPath : fileName;
	const safeView = viewName.trim().replace(/[\r\n]+/g, ' ');
	return safeView ? `![[${target}#${safeView}]]` : `![[${target}]]`;
}

/** Computes a deterministic fuzzy match score (0 = no match, higher = better). */
export function fuzzyScoreText(needle: string, haystack: string): number {
	const q = needle.trim().toLowerCase();
	if (!q) return 1;
	const h = haystack.toLowerCase();
	if (!h) return 0;
	if (h === q) return 1000;
	if (h.startsWith(q)) return 950 - Math.min(150, h.length - q.length);

	const idx = h.indexOf(q);
	if (idx >= 0) {
		const prev = h[idx - 1] ?? ' ';
		const wordBoundary = /[\s/_.:-]/.test(prev);
		if (wordBoundary) return 750 - Math.min(150, idx * 2);
		return 550 - Math.min(150, idx * 2);
	}

	// Ordered subsequence match
	let qi = 0;
	let consecutive = 0;
	let bonus = 0;
	for (let hi = 0; hi < h.length && qi < q.length; hi++) {
		if (h[hi] === q[qi]) {
			qi += 1;
			consecutive += 1;
			if (hi === 0 || /[\s/_.:-]/.test(h[hi - 1] ?? '')) bonus += 16;
			bonus += Math.min(12, consecutive * 3);
		} else {
			consecutive = 0;
		}
	}
	if (qi < q.length) return 0;
	return Math.min(350, Math.max(40, 200 + bonus - Math.min(140, h.length - q.length)));
}

/** Ranks views by fuzzy match across view name, base file, type, columns, and filters. */
export function rankViews(
	views: readonly BaseViewEntry[],
	query: string,
	bookmarks: ReadonlySet<string>,
	options: { favoritesOnly?: boolean; bookmarkedFirst?: boolean } = {},
): RankedView[] {
	const trimmed = query.trim();
	const tokens = trimmed ? trimmed.toLowerCase().split(/\s+/).filter(Boolean) : [];
	const favoritesOnly = options.favoritesOnly ?? false;
	const bookmarkedFirst = options.bookmarkedFirst ?? true;
	const out: RankedView[] = [];

	for (const view of views) {
		const bookmarked = bookmarks.has(view.bookmarkKey);
		if (favoritesOnly && !bookmarked) continue;

		if (tokens.length === 0) {
			out.push({
				view,
				score: bookmarked && bookmarkedFirst ? 200 : 100,
				bookmarked,
			});
			continue;
		}

		const filterText = [...view.viewFilters, ...view.baseFilters].join(' ');

		let total = 0;
		let matchedAll = true;
		for (const token of tokens) {
			const nameScore = fuzzyScoreText(token, view.name) * 1.5;
			const baseScore = fuzzyScoreText(token, view.baseName) * 1.15;
			const pathScore = fuzzyScoreText(token, view.basePath) * 0.9;
			const typeScore = fuzzyScoreText(token, view.type) * 0.85;
			const colScore = view.columns.reduce((acc, col) => Math.max(acc, fuzzyScoreText(token, col)), 0) * 0.7;
			const groupScore = view.groupBy ? fuzzyScoreText(token, view.groupBy) * 0.65 : 0;
			const filterScore = fuzzyScoreText(token, filterText) * 0.6;
			const best = Math.max(nameScore, baseScore, pathScore, typeScore, colScore, groupScore, filterScore);
			if (best <= 0) {
				matchedAll = false;
				break;
			}
			total += Math.round(best);
		}
		if (!matchedAll) continue;
		if (bookmarked && bookmarkedFirst) total += 60;
		out.push({ view, score: total, bookmarked });
	}

	out.sort((a, b) => {
		if (b.score !== a.score) return b.score - a.score;
		const baseCmp = a.view.basePath.localeCompare(b.view.basePath);
		if (baseCmp !== 0) return baseCmp;
		return a.view.name.localeCompare(b.view.name);
	});
	return out;
}

/** Canonical structural signature for duplicate-view detection (independent of view name). */
export function viewStructuralSignature(view: BaseViewEntry): string {
	const type = view.type.trim().toLowerCase();
	const cols = view.columns.map((c) => c.trim().toLowerCase()).join(',');
	const sort = view.sort.map((s) => `${s.property.trim().toLowerCase()}:${s.direction}`).join(',');
	const filters = [...view.viewFilters]
		.map((f) => f.trim().toLowerCase().replace(/\s+/g, ' '))
		.sort()
		.join('&&');
	const groupBy = (view.groupBy ?? '').trim().toLowerCase();
	const limit = view.limit === null ? '' : String(view.limit);
	return `${type}|${cols}|${sort}|${filters}|${groupBy}|${limit}`;
}

/** Detects structural duplicate views (groups with 2 or more views sharing identical layout/filter/sort rules). */
export function findDuplicateViews(views: readonly BaseViewEntry[]): DuplicateViewGroup[] {
	const groups = new Map<string, BaseViewEntry[]>();
	for (const view of views) {
		const sig = viewStructuralSignature(view);
		const list = groups.get(sig);
		if (list) list.push(view);
		else groups.set(sig, [view]);
	}

	const duplicates: DuplicateViewGroup[] = [];
	for (const [signature, list] of groups.entries()) {
		if (list.length < 2) continue;
		const first = list[0]!;
		duplicates.push({
			signature,
			type: first.type,
			columns: [...first.columns],
			sort: first.sort.map((s) => ({ ...s })),
			filters: [...first.viewFilters],
			views: [...list].sort((a, b) => a.basePath.localeCompare(b.basePath) || a.name.localeCompare(b.name)),
		});
	}

	duplicates.sort((a, b) => b.views.length - a.views.length || a.signature.localeCompare(b.signature));
	return duplicates;
}

function cloneFilterTree(raw: unknown): unknown {
	if (raw === undefined || raw === null) return undefined;
	try {
		return JSON.parse(JSON.stringify(raw)) as unknown;
	} catch {
		return undefined;
	}
}

/** Converts an existing `BaseViewEntry` into a reusable `ViewPresetTemplate`. */
export function viewToPreset(view: BaseViewEntry, presetName?: string): ViewPresetTemplate {
	const name = (presetName ?? view.name).trim() || view.name;
	const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'preset';
	const rawFilters = cloneFilterTree(view.rawFilters);
	return {
		id: `preset-${slug}-${Date.now().toString(36)}`,
		name,
		type: view.type || 'table',
		columns: [...view.columns],
		sort: view.sort.map((s) => ({ ...s })),
		filters: [...view.viewFilters],
		...(rawFilters !== undefined ? { rawFilters } : {}),
		groupBy: view.groupBy,
		limit: view.limit,
	};
}

/** Formats a YAML string scalar safely (quoting when needed for YAML safety). */
export function formatYamlScalar(value: string): string {
	const needsQuote =
		value === '' ||
		/^\s|\s$/.test(value) ||
		/[\r\n]/.test(value) ||
		value.endsWith(':') ||
		/^[-?:,[\]{}#&*!|>'"%@`]/.test(value) ||
		/:\s|#/.test(value) ||
		/^(true|false|null|yes|no|on|off|~)$/i.test(value) ||
		/^[+-]?\d+(\.\d+)?$/.test(value);
	if (!needsQuote) return value;
	const escaped = value
		.replace(/\\/g, '\\\\')
		.replace(/"/g, '\\"')
		.replace(/\r/g, '\\r')
		.replace(/\n/g, '\\n');
	return `"${escaped}"`;
}

/** Recursively serializes a Bases `filters` YAML node (`and`/`or`/`not`, list, or scalar). */
function serializeFilterNode(node: unknown, indent: string, indentUnit: string, depth = 0): string[] {
	if (depth > 8 || node === null || node === undefined) return [];
	if (typeof node === 'string') {
		const trimmed = node.trim();
		return trimmed ? [`${indent}${formatYamlScalar(trimmed)}`] : [];
	}
	if (typeof node === 'number' || typeof node === 'boolean') {
		return [`${indent}${String(node)}`];
	}
	if (Array.isArray(node)) {
		const out: string[] = [];
		for (const item of node) {
			if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') {
				const s = String(item).trim();
				if (s) out.push(`${indent}- ${formatYamlScalar(s)}`);
			} else if (isRecord(item)) {
				const entries = Object.entries(item);
				if (entries.length === 0) continue;
				const [firstKey, firstVal] = entries[0]!;
				const childIndent = `${indent}  ${indentUnit}`;
				if (typeof firstVal === 'string' || typeof firstVal === 'number' || typeof firstVal === 'boolean') {
					out.push(`${indent}- ${firstKey}: ${formatYamlScalar(String(firstVal))}`);
				} else {
					out.push(`${indent}- ${firstKey}:`);
					out.push(...serializeFilterNode(firstVal, childIndent, indentUnit, depth + 1));
				}
				for (const [k, v] of entries.slice(1)) {
					if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
						out.push(`${indent}  ${k}: ${formatYamlScalar(String(v))}`);
					} else {
						out.push(`${indent}  ${k}:`);
						out.push(...serializeFilterNode(v, childIndent, indentUnit, depth + 1));
					}
				}
			}
		}
		return out;
	}
	if (isRecord(node)) {
		const out: string[] = [];
		for (const [key, val] of Object.entries(node)) {
			if (val === null || val === undefined) continue;
			if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
				out.push(`${indent}${key}: ${formatYamlScalar(String(val))}`);
			} else {
				const children = serializeFilterNode(val, `${indent}${indentUnit}`, indentUnit, depth + 1);
				if (children.length > 0) {
					out.push(`${indent}${key}:`);
					out.push(...children);
				}
			}
		}
		return out;
	}
	return [];
}

/** Detects whether a file uses CRLF or LF line endings. */
export function detectLineEnding(source: string): '\r\n' | '\n' {
	return source.includes('\r\n') ? '\r\n' : '\n';
}

/** Detects the indentation string used in a `.base` file (defaults to 2 spaces). */
export function detectIndentUnit(source: string): string {
	const lines = source.split(/\r?\n/);
	for (const line of lines) {
		if (!line.trim() || line.trim().startsWith('#')) continue;
		if (line.startsWith('\t')) return '\t';
		const match = /^( +)\S/.exec(line);
		if (match?.[1]) {
			const len = match[1].length;
			if (len === 4) return '    ';
			if (len === 2) return '  ';
		}
	}
	return '  ';
}

/** Serializes a `ViewPresetTemplate` into YAML lines for insertion under `views:`. */
export function serializeViewBlock(
	preset: ViewPresetTemplate,
	viewName: string,
	itemIndent: string,
	indentUnit: string,
): string[] {
	const propIndent = `${itemIndent}  `;
	const nestedIndent = `${propIndent}${indentUnit}`;
	const deeperIndent = `${nestedIndent}${indentUnit}`;
	const lines: string[] = [];

	lines.push(`${itemIndent}- type: ${formatYamlScalar(preset.type || 'table')}`);
	lines.push(`${propIndent}name: ${formatYamlScalar(viewName)}`);

	if (preset.rawFilters !== undefined && preset.rawFilters !== null) {
		if (typeof preset.rawFilters === 'string' && preset.rawFilters.trim()) {
			lines.push(`${propIndent}filters: ${formatYamlScalar(preset.rawFilters.trim())}`);
		} else {
			const serialized = serializeFilterNode(preset.rawFilters, nestedIndent, indentUnit);
			if (serialized.length > 0) {
				lines.push(`${propIndent}filters:`);
				lines.push(...serialized);
			}
		}
	} else if (preset.filters.length > 0) {
		lines.push(`${propIndent}filters:`);
		lines.push(`${nestedIndent}and:`);
		for (const expr of preset.filters) {
			lines.push(`${deeperIndent}- ${formatYamlScalar(expr)}`);
		}
	}

	if (preset.columns.length > 0) {
		lines.push(`${propIndent}order:`);
		for (const col of preset.columns) {
			lines.push(`${nestedIndent}- ${formatYamlScalar(col)}`);
		}
	}

	if (preset.sort.length > 0) {
		lines.push(`${propIndent}sort:`);
		for (const rule of preset.sort) {
			lines.push(`${nestedIndent}- property: ${formatYamlScalar(rule.property)}`);
			lines.push(`${nestedIndent}  direction: ${rule.direction}`);
		}
	}

	if (preset.groupBy) {
		const m = /^(.+?)\s+\((ASC|DESC)\)$/i.exec(preset.groupBy);
		if (m?.[1] && m[2]) {
			lines.push(`${propIndent}groupBy:`);
			lines.push(`${nestedIndent}property: ${formatYamlScalar(m[1].trim())}`);
			lines.push(`${nestedIndent}direction: ${m[2].toUpperCase()}`);
		} else {
			lines.push(`${propIndent}groupBy: ${formatYamlScalar(preset.groupBy)}`);
		}
	}

	if (preset.limit !== null && preset.limit > 0) {
		lines.push(`${propIndent}limit: ${Math.round(preset.limit)}`);
	}

	return lines;
}

/** Computes a compact unified-style line diff between `before` and `after`. */
export function computeLineDiff(before: string, after: string, contextRadius = 2): DiffLine[] {
	const oldLines = before.split(/\r?\n/);
	const newLines = after.split(/\r?\n/);

	let prefix = 0;
	while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) {
		prefix += 1;
	}

	let oldEnd = oldLines.length - 1;
	let newEnd = newLines.length - 1;
	while (oldEnd >= prefix && newEnd >= prefix && oldLines[oldEnd] === newLines[newEnd]) {
		oldEnd -= 1;
		newEnd -= 1;
	}

	const diff: DiffLine[] = [];
	const ctxStart = Math.max(0, prefix - contextRadius);
	for (let i = ctxStart; i < prefix; i++) {
		diff.push({ kind: 'context', lineNumber: i + 1, text: oldLines[i] ?? '' });
	}
	for (let i = prefix; i <= oldEnd; i++) {
		diff.push({ kind: 'remove', lineNumber: i + 1, text: oldLines[i] ?? '' });
	}
	for (let i = prefix; i <= newEnd; i++) {
		diff.push({ kind: 'add', lineNumber: i + 1, text: newLines[i] ?? '' });
	}
	const ctxEnd = Math.min(newLines.length - 1, newEnd + contextRadius);
	for (let i = newEnd + 1; i <= ctxEnd; i++) {
		diff.push({ kind: 'context', lineNumber: i + 1, text: newLines[i] ?? '' });
	}
	return diff;
}

/**
 * Injects a new view from `preset` into a `.base` YAML string while preserving all existing
 * comments, key ordering, indentation, trailing newline, and CRLF (`\r\n`) or LF (`\n`) line endings.
 */
export function injectViewIntoBaseYaml(
	source: string,
	preset: ViewPresetTemplate,
	options: InjectViewOptions = {},
	parseYamlFn?: ParseYamlFn,
): InjectViewResult {
	const eol = detectLineEnding(source);
	const indentUnit = detectIndentUnit(source);
	const hadTrailingNewline = source.endsWith('\n');
	const desiredName = (options.name ?? preset.name).trim();

	if (!desiredName) {
		return {
			ok: false,
			error: 'View name cannot be empty.',
			resolvedName: '',
			before: source,
			after: source,
			lineEnding: eol,
			indent: indentUnit,
			diffLines: [],
		};
	}

	const parsed = parseBaseFile('target.base', source, parseYamlFn);
	const existingNames = new Set(parsed.views.map((v) => v.name.toLowerCase()));
	let resolvedName = desiredName;

	if (existingNames.has(resolvedName.toLowerCase())) {
		if (options.autoSuffix === false) {
			return {
				ok: false,
				error: `A view named "${desiredName}" already exists in this .base file.`,
				resolvedName,
				before: source,
				after: source,
				lineEnding: eol,
				indent: indentUnit,
				diffLines: [],
			};
		}
		let counter = 2;
		while (existingNames.has(`${desiredName} (${counter})`.toLowerCase())) {
			counter += 1;
		}
		resolvedName = `${desiredName} (${counter})`;
	}

	const rawLines = source === '' ? [] : source.replace(/\r\n/g, '\n').split('\n');
	if (hadTrailingNewline && rawLines.length > 0 && rawLines[rawLines.length - 1] === '') {
		rawLines.pop();
	}

	const { viewsKeyLine, viewsSectionEndLine, isEmptyInline, itemIndent } = locateViewSpans(
		rawLines.join('\n'),
	);

	let nextLines: string[];
	if (viewsKeyLine >= 0) {
		const effectiveItemIndent = itemIndent ?? indentUnit;
		const block = serializeViewBlock(preset, resolvedName, effectiveItemIndent, indentUnit);
		if (isEmptyInline) {
			nextLines = [
				...rawLines.slice(0, viewsKeyLine),
				'views:',
				...block,
				...rawLines.slice(viewsKeyLine + 1),
			];
		} else {
			const insertAt = viewsSectionEndLine + 1;
			nextLines = [
				...rawLines.slice(0, insertAt),
				...block,
				...rawLines.slice(insertAt),
			];
		}
	} else {
		const block = serializeViewBlock(preset, resolvedName, indentUnit, indentUnit);
		const prefix = [...rawLines];
		if (prefix.length > 0 && prefix[prefix.length - 1] !== '') {
			prefix.push('');
		}
		nextLines = [...prefix, 'views:', ...block];
	}

	const after = nextLines.join(eol) + (hadTrailingNewline || source === '' ? eol : '');
	return {
		ok: true,
		error: null,
		resolvedName,
		before: source,
		after,
		lineEnding: eol,
		indent: indentUnit,
		diffLines: computeLineDiff(source, after),
	};
}

/** Verifies whether an undo record can safely revert the current file without overwriting manual edits. */
export function canApplyUndo(currentContent: string, record: UndoRecord | null): {
	ok: boolean;
	reason: string | null;
} {
	if (!record) {
		return { ok: false, reason: 'There is no recent .base view change to undo.' };
	}
	if (currentContent !== record.afterContent) {
		return {
			ok: false,
			reason: `${record.basePath} was edited after "${record.viewName}" was added. Undo skipped to protect your changes.`,
		};
	}
	return { ok: true, reason: null };
}
