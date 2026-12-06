// GitHub Sponsors Pro facade. Values match the pro block in product.yaml.
// Upgrade links route through notemods.com/pro/go?p=bases-saved-views&s=... (zero hardcoded GitHub Sponsors URLs).
import type { SponsorsConfig, SponsorsManager } from './license/index';
import {
	proNeededText,
	proValueCardUrl,
	showProNoticeWithWhatPro,
} from './license/github-obsidian';
import type { Notice } from 'obsidian';

export const PLUGIN_ID = 'bases-saved-views';
export const PRO_LABEL = 'Pro';
export const YAML_LABEL = 'YAML';
export const JSON_LABEL = 'JSON';
export const MARKDOWN_LABEL = 'Markdown';
export const CRLF_LABEL = 'CRLF';

export const UPGRADE_COMMAND_ID = 'upgrade-to-pro';
export const UPGRADE_COMMAND_NAME = `Upgrade to ${PRO_LABEL}`;

export const SPONSORS: SponsorsConfig = {
	// Public client id of the seller's OAuth App (device flow on, no client secret anywhere).
	clientId: 'Ov23lic5UPGPZqhBlBGg',
	sponsorLogin: 'theluckystrike',
	minMonthlyUsd: 9,
	oneTimeUsd: 29,
	// 0 = a one-time sponsorship turns Pro on for life.
	oneTimeMonths: 0,
	// Read-only profile access: the sponsorship tier fields need it. No repository or write access.
	scope: 'read:user',
};

export const PRO_UI = {
	proSummary:
		'Pro adds reusable saved view presets and cloning with dry-run YAML diff and 1-click Undo, cross-base duplicate view detection, and Markdown or JSON view catalog export.',
	priceText:
		'Sponsor $29 once for lifetime Pro or $9/mo (cancel anytime) across 278+ NoteMods plugins. When you have paid $29 in total, Pro stays on.',
};

export const PRESET_PRO_LEAD = `Saved view presets, cloning, and atomic ${YAML_LABEL} injection are ${PRO_LABEL} features.`;
export const DUPLICATE_PRO_LEAD = `Cross-base duplicate view detection is a ${PRO_LABEL} feature.`;
export const EXPORT_PRO_LEAD = `Exporting the Bases view catalog to ${MARKDOWN_LABEL} or ${JSON_LABEL} is a ${PRO_LABEL} feature.`;

let manager: SponsorsManager | null = null;
let whatPro: (() => void) | null = null;

/** Appends `(Pro)` to a UI control label consistently. */
export function proLabel(label: string): string {
	return `${label} (${PRO_LABEL})`;
}

/** True when Pro features are active. Reads cached state and never sends a network request. */
export function isPro(): boolean {
	return manager?.isPro() ?? false;
}

/** Connects the facade to the active GitHub Sponsors manager. */
export function bindPro(pro: SponsorsManager): void {
	manager = pro;
}

/** Connects the callback that opens the What Pro adds modal from Pro notices. */
export function bindWhatPro(open: (() => void) | null): void {
	whatPro = open;
}

/** Disconnects the manager and callbacks on plugin unload. */
export function resetPro(): void {
	manager = null;
	whatPro = null;
}

/** Shows the shared Pro notice with the What Pro adds link. */
export function proNotice(lead: string): Notice | null {
	return showProNoticeWithWhatPro(manager, lead, () => whatPro?.());
}

/** Returns in-view Pro gate guidance text tailored to the current account state. */
export function proText(lead: string): string {
	return proNeededText(manager, lead);
}

/** Returns the measured NoteMods /pro/go URL attributed to this plugin and surface. */
export function upgradeUrl(surface = 'settings'): string {
	return proValueCardUrl(PLUGIN_ID, surface);
}

/** Opens the measured NoteMods /pro/go page in the browser. */
export function openUpgradePage(surface = 'command'): string {
	const url = upgradeUrl(surface);
	window.open(url);
	return url;
}
