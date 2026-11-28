// Pure-TS Markdown and JSON view catalog exporter for Bases Saved Views.
import { buildBaseEmbedLink, type BaseViewEntry } from './base-parser';

export type CatalogExportFormat = 'markdown' | 'json';

export const DEFAULT_EXPORT_FOLDER = 'Bases Exports';

function escapeMarkdownCell(value: string): string {
	return value
		.replace(/\r?\n/g, ' ')
		.replace(/\|/g, '\\|')
		.trim();
}

/** Formats all indexed `.base` views as a clean Markdown inventory table with embed syntax. */
export function formatCatalogMarkdown(
	views: readonly BaseViewEntry[],
	bookmarks: ReadonlySet<string>,
	useFullPath = false,
): string {
	const allPaths = Array.from(new Set(views.map((v) => v.basePath)));
	const lines: string[] = [
		'# Bases View Catalog',
		'',
		`Total views: ${views.length} across ${allPaths.length} Base file${allPaths.length === 1 ? '' : 's'}.`,
		'',
		'| Favorite | Base | View | Type | Columns | Sort | Filters | Embed |',
		'| --- | --- | --- | --- | --- | --- | --- | --- |',
	];

	for (const view of views) {
		const fav = bookmarks.has(view.bookmarkKey) ? 'Yes' : '';
		const cols = view.columns.length > 0 ? view.columns.join(', ') : '-';
		const sort = view.sort.length > 0 ? view.sort.map((s) => `${s.property} ${s.direction}`).join(', ') : '-';
		const filters = view.viewFilters.length > 0 ? view.viewFilters.join('; ') : '-';
		const embed = buildBaseEmbedLink(view.basePath, view.name, allPaths, useFullPath);
		lines.push(
			`| ${fav} | ${escapeMarkdownCell(view.basePath)} | ${escapeMarkdownCell(view.name)} | ${escapeMarkdownCell(view.type)} | ${escapeMarkdownCell(cols)} | ${escapeMarkdownCell(sort)} | ${escapeMarkdownCell(filters)} | \`${escapeMarkdownCell(embed)}\` |`,
		);
	}

	return `${lines.join('\n')}\n`;
}

/** Formats all indexed `.base` views as a structured JSON catalog. */
export function formatCatalogJson(
	views: readonly BaseViewEntry[],
	bookmarks: ReadonlySet<string>,
	useFullPath = false,
): string {
	const allPaths = Array.from(new Set(views.map((v) => v.basePath)));
	const payload = {
		schemaVersion: 1,
		totalBases: allPaths.length,
		totalViews: views.length,
		views: views.map((view) => ({
			basePath: view.basePath,
			baseName: view.baseName,
			name: view.name,
			type: view.type,
			bookmarked: bookmarks.has(view.bookmarkKey),
			columns: view.columns,
			sort: view.sort,
			viewFilters: view.viewFilters,
			baseFilters: view.baseFilters,
			groupBy: view.groupBy,
			limit: view.limit,
			embed: buildBaseEmbedLink(view.basePath, view.name, allPaths, useFullPath),
		})),
	};
	return `${JSON.stringify(payload, null, 2)}\n`;
}

/** Builds a safe normalized vault path for an exported catalog file. */
export function buildExportFilePath(
	folder: string,
	format: CatalogExportFormat,
	now: Date = new Date(),
): string {
	const cleanFolder = folder
		.replace(/\\/g, '/')
		.replace(/^\/+|\/+$/g, '')
		.replace(/\.\.+/g, '')
		.trim();
	const yyyy = String(now.getUTCFullYear());
	const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
	const dd = String(now.getUTCDate()).padStart(2, '0');
	const ext = format === 'json' ? 'json' : 'md';
	const fileName = `bases-view-catalog-${yyyy}-${mm}-${dd}.${ext}`;
	return cleanFolder ? `${cleanFolder}/${fileName}` : fileName;
}
