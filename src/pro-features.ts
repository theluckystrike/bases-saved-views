// Pro feature descriptors for the What Pro adds modal and gate verification.
import type { WhatProFeature } from './license/github-obsidian';

export const PRO_FEATURES: readonly WhatProFeature[] = [
	{
		id: 'view-presets',
		line: 'Save, clone, and inject reusable filter, column, and sort presets into any .base file while preserving comments and CRLF, with 1-click Undo.',
		gate: { file: 'src/main.ts', text: 'PRESET_PRO_LEAD' },
	},
	{
		id: 'duplicate-detector',
		line: 'Scan every .base file to find views with identical filters, columns, and sort rules so you can consolidate redundant views.',
		gate: { file: 'src/main.ts', text: 'DUPLICATE_PRO_LEAD' },
	},
	{
		id: 'catalog-export',
		line: 'Export a complete inventory of every .base file, view rule, bookmark, and embed link as a Markdown table or JSON file.',
		gate: { file: 'src/main.ts', text: 'EXPORT_PRO_LEAD' },
	},
];
