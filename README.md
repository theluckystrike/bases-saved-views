# Bases Saved Views

<img src="https://raw.githubusercontent.com/theluckystrike/bases-saved-views/HEAD/docs/walkthrough.gif" alt="Bases Saved Views quick-switcher, inspector, and settings walkthrough" width="720">

Bases Saved Views indexes every `.base` file and named view in your Obsidian vault so you can search, bookmark, inspect, open, and embed views from one place. The free plugin runs locally in pure TypeScript on desktop and mobile with zero network requests. Pro adds reusable view presets with dry-run YAML diff previews and one-click Undo, cross-base duplicate view detection, and Markdown or JSON catalog export.

## Features

### Fuzzy quick-switcher and view inspector

<img src="https://raw.githubusercontent.com/theluckystrike/bases-saved-views/HEAD/docs/view-switcher.png" alt="Fuzzy quick-switcher showing all .base views with bookmark stars and the live view inspector" width="720">

Open the quick-switcher from the Command Palette to see every named view across all `.base` files in your vault. Type any part of a view name, `.base` filename, folder path, view type (`table`, `cards`, `list`, `map`), column name, or filter expression to narrow the list.

Select a view with the keyboard or mouse to inspect its columns, sort order, view-level filters, base-level filters, `groupBy` rule, and row limit before you open it. Select the star icon beside any view to bookmark it and keep your daily views at the top of the list. Use the Favorites toggle or the dedicated bookmarked views command when you only want starred views.

### One-click open and embed insertion

<img src="https://raw.githubusercontent.com/theluckystrike/bases-saved-views/HEAD/docs/embed-insert.png" alt="Note showing an inserted Projects.base#Active sprint embed" width="720">

Open any `.base` file directly to the selected named view in the current tab or in a new tab. When you are writing a dashboard or project note, select Insert embed or run the Insert Bases view embed command to place `File.base#View` embed syntax at the cursor.

Bases Saved Views automatically picks the shortest unique `.base` filename when no other `.base` file shares that name, and expands to the full vault path whenever two `.base` files share a filename. You can also choose to always use the full vault path in Settings, or copy the embed link directly to your clipboard.

### Saved view presets, duplicate detection, and catalog export (Pro)

<img src="https://raw.githubusercontent.com/theluckystrike/bases-saved-views/HEAD/docs/what-pro-demos.png" alt="Interactive What Pro adds demos showing YAML diff preview, duplicate detection, and catalog export" width="720">

Reuse your best filter, column, and sort layouts across multiple `.base` files without copying YAML by hand. With Pro, you can save any existing view as a named preset template, create a new preset from scratch, or clone an existing view into the same or another `.base` file.

Before any file is changed, Bases Saved Views shows a live dry-run YAML diff preview with the resolved view name and line-ending status. When you confirm, the plugin writes through Obsidian's atomic `vault.process` API while preserving existing comments, trailing keys such as `formulas:`, indentation, and CRLF or LF line endings. If you change your mind, run Undo last `.base` view change to restore the exact prior file content. Undo checks that the file has not been edited since the write so later manual edits are never overwritten.

Large vaults often accumulate copies of the same table or card layout under different view names. Run Find duplicate views across Bases to scan every `.base` file and group views that share identical type, columns, sort rules, filters, grouping, and row limits, with one-click navigation to each copy. Run Export Bases view catalog to generate a structured inventory of every `.base` file and named view in your vault as a Markdown table (complete with bookmark flags and embed links) or as JSON. You can save the catalog to a chosen vault folder, copy it to the clipboard, or do both.

### Settings and Pro value card

<img src="https://raw.githubusercontent.com/theluckystrike/bases-saved-views/HEAD/docs/settings-pro.png" alt="Bases Saved Views settings tab with embed options, presets list, and Pro value card" width="720">

Configure embed path style, tab behavior, bookmark ordering, export destination, and saved presets in one native Obsidian settings tab. Free users can try every Pro capability on sample `.base` files inside the interactive What Pro adds window without touching vault notes.

## Install

1. Open Settings in Obsidian and go to Community plugins.
2. Select Browse and search for Bases Saved Views.
3. Select Install, then turn the plugin on.

To install manually from a GitHub release, download `main.js`, `manifest.json`, and `styles.css` into `.obsidian/plugins/bases-saved-views/` inside your vault, then reload Obsidian and enable the plugin.

## Usage

Run these commands from the Command Palette (`Cmd/Ctrl + P`):

| Command | Tier | Action |
|---|---|---|
| Open Bases view switcher | Free | Search, bookmark, inspect, open, or embed any named `.base` view. |
| Open bookmarked Bases views | Free | Open the switcher filtered to starred views only. |
| Insert Bases view embed | Free | Pick a view and insert its embed syntax into the active Markdown note. |
| Create or save Bases view preset | Pro | Define a reusable view preset template. |
| Apply saved view preset to a Base | Pro | Preview the YAML diff and inject a preset into a `.base` file. |
| Undo last `.base` view change | Pro | Safely revert the most recent preset injection. |
| Find duplicate views across Bases | Pro | List structurally identical views across all `.base` files. |
| Export Bases view catalog | Pro | Save or copy a Markdown table or JSON inventory of all views. |

Assign a hotkey to Open Bases view switcher in Settings -> Hotkeys to jump to any view in two keystrokes.

## Settings

| Setting | Tier | Purpose |
|---|---|---|
| Embed link path style | Free | Choose shortest unique `.base` filename or always full vault path. |
| Open views in a new tab | Free | Open chosen views in a new workspace tab instead of replacing the current tab. |
| Show bookmarked views first | Free | Keep starred views pinned above non-starred views in the switcher. |
| Export destination | Pro | Save catalog exports to the vault, copy to the clipboard, or both. |
| Export folder | Pro | Folder path where Markdown and JSON catalog files are written (default `Bases Exports`). |
| Saved view presets | Pro | Review, create, or delete saved view preset templates. |

## FAQ

### Does Bases Saved Views modify my `.base` files in free mode

No. All free features (indexing, fuzzy switching, bookmarking, inspecting, opening, and copying or inserting embeds) are read-only for `.base` files. Only explicit Pro preset injection or cloning writes to a `.base` file, and only after you review the dry-run YAML diff preview.

### Will preset injection break comments or Windows CRLF line endings

No. The YAML injector detects CRLF or LF line endings and indentation from the target `.base` file, appends the new view block cleanly inside the `views:` section before any trailing top-level keys, and leaves existing comments untouched.

### Does this plugin work on mobile

Yes. `isDesktopOnly` is `false` and the plugin uses only cross-platform Obsidian APIs.

### What happens when I rename a `.base` file

Bases Saved Views automatically updates the cache and migrates saved bookmarks for that `.base` file to the new path.

## Payment, account and network

The core features are free. Pro features need a GitHub Sponsors sponsorship of theluckystrike: $9 a month or more, or $29 once. A total payment of $29 meets the payment requirement for Pro without further payment. Sign-in and the checks below still apply. Your notes stay readable and editable with or without Pro.

[One payment turns on Pro in every NoteMods plugin](https://notemods.com/pro/).

GitHub handles the payment. Sponsor at https://notemods.com/pro/go?p=bases-saved-views&s=readme. You need no account for the free features. Pro needs the GitHub account that sponsors.

Until you select "Sign in with GitHub" in the settings, Bases Saved Views makes no network requests. Sign in uses the GitHub device flow. Bases Saved Views sends its public client ID and the scope `read:user` to `https://github.com/login/device/code` and shows you a code. While you enter the code at https://github.com/login/device, it asks `https://github.com/login/oauth/access_token` every few seconds to check the sign-in status. The scope permits profile reads only. GitHub needs this access to show the sponsorship tier. It grants no repository scope and no write access.

After sign in, Bases Saved Views sends one query to `https://api.github.com/graphql`. It checks if the signed-in account sponsors theluckystrike. It asks for the tier and the total payment to theluckystrike. The plugin reuses a successful check for 7 days. Failed checks can retry after 6 hours. Select Refresh to request an earlier check. It sends no note content, file names or other vault data, and it has no telemetry.

After a successful check, Pro can work offline for up to 14 days. Sign out or a negative sponsorship answer turns Pro off. The plugin stores the GitHub token through the secret storage API of Obsidian. It does not put the token in its saved settings or its local sponsorship data. The local storage of this device keeps your GitHub login, the tier and the time of the last check. Sign out clears the token. You can also revoke the access in your GitHub settings, under Applications.

## Support

Report bugs or request features in the GitHub repository issue tracker. You can also explore more small Obsidian plugins at [notemods.com](https://notemods.com). After an update, Bases Saved Views opens a single background "What's new" tab once so you can see recent changes; it makes no network requests.
