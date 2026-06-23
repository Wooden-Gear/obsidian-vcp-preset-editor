# AGENTS.md

## Project Name

VCP Preset Editor — an Obsidian plugin for managing VCPTavern presets in VCPToolBox.

## Overview

This repository contains an Obsidian community plugin that connects to the VCPTavern admin API exposed by VCPToolBox. The plugin provides a settings page, authenticated network helpers, and a custom right-side panel for browsing, creating, editing, saving, and deleting presets.

The current codebase is more than a minimal skeleton: it includes preset list loading, preset CRUD operations, autosave behavior, handling for local source snippets, and wiki-link expansion so preset content can reference Obsidian vault notes. The editor UI is implemented inside a custom `ItemView`, with supporting logic for suggestions, wiki reference parsing, and plugin settings persistence.

## Technology Stack

- Language/Runtime: TypeScript targeting ES2019, compiled to JavaScript for the Obsidian runtime
- Framework(s): Obsidian plugin API
- Key Dependencies: `obsidian` API types/shims, network `fetch`, Obsidian `ItemView`, `Modal`, `PluginSettingTab`, `AbstractInputSuggest`
- Build Tools: Rollup 3, `rollup-plugin-typescript2`, `@rollup/plugin-node-resolve`, `@rollup/plugin-commonjs`, TypeScript 4.9

## Project Structure

```text
.
├── manifest.json              # Obsidian plugin manifest (id, name, version, entrypoint, CSS)
├── package.json               # npm metadata and build scripts
├── package-lock.json          # Locked dependency tree
├── rollup.config.js           # Rollup bundling configuration
├── tsconfig.json              # TypeScript compiler settings
├── main.js                    # Bundled runtime entrypoint used by Obsidian
├── main.js.map                # Source map for the bundled runtime
├── styles.css                 # Plugin UI styling for the custom view and suggestions
├── README.md                  # User-facing setup and usage notes (Chinese)
└── src/
    ├── main.ts                # Plugin entrypoint, commands, settings, persistence, autosave coordination
    ├── settings.ts            # Settings model and plugin settings tab
    ├── api/
    │   └── vcptavern.ts       # VCPTavern admin API helper functions (list/get/save/delete)
    ├── core/
    │   └── wikiRef.ts         # Wiki-link parsing and expansion utilities
    ├── views/
    │   ├── PresetPanelView.ts  # Main preset editor view and UI logic
    │   └── WikiLinkTextareaSuggest.ts # Wiki-link / block reference textarea suggestions
    └── types/
        └── obsidian-shim.d.ts  # Minimal Obsidian API type shims for TypeScript
```

## Key Features

- Connects to a VCPTavern backend via configurable Base URL and Basic/Bearer authentication
- Lists, loads, creates, saves, and deletes presets through the `/admin_api/vcptavern/presets` endpoints
- Provides a custom right-side editor panel inside Obsidian
- Supports rule editing, reordering, collapsing/expanding, and per-rule source/preview modes
- **Supports content segments within rules**: each rule can have multiple content blocks, each with its own enable/disable toggle, similar to rule-level toggling
- Persists preset source snippets locally so wiki references can be expanded against vault content
- Expands Obsidian wiki links such as `[[file]]`, `[[file#heading]]`, and `[[file#^blockId]]`
- Offers textarea suggestions for wiki links and block references
- Includes autosave behavior on changes and on referenced-file modifications

## Getting Started

### Prerequisites

- Node.js and npm
- Obsidian desktop app
- A VCPToolBox / VCPTavern backend server reachable from Obsidian

### Installation

```bash
npm install
npm run build
```

### Usage

- Copy or link the plugin folder into your Obsidian vault at `.obsidian/plugins/vcp-preset-editor/`
- Enable the plugin in Obsidian Community plugins
- Open the command palette and use:
  - `vcptavern:open-editor`
  - `vcptavern:refresh-presets`
  - `vcptavern:new-preset`
  - `vcptavern:save-current-preset`
  - `vcptavern:toggle-autosave`
- Configure the backend URL and credentials in the plugin settings page

## Development

### Available Scripts

- `npm run build` — bundles `src/main.ts` into `main.js` using Rollup
- `npm run dev` — runs Rollup in watch mode for iterative development

### Development Workflow

1. Install dependencies with `npm install`
2. Run `npm run dev` while editing TypeScript sources
3. Run `npm run build` before packaging or copying into the vault
4. Reload the plugin in Obsidian after rebuilding `main.js`

## Configuration

- `manifest.json` defines the plugin metadata, runtime entrypoint, minimum Obsidian version, and CSS file
- `package.json` defines the build scripts and dev dependencies
- `tsconfig.json` configures TypeScript output to `dist/` during compilation, though Rollup writes the final runtime bundle to `main.js`
- `rollup.config.js` bundles `src/main.ts` into a CommonJS plugin entrypoint and marks `obsidian` as external
- Plugin settings stored through Obsidian include:
  - `baseUrl`
  - `authMode`
  - `basicUsername` / `basicPassword`
  - `bearerToken`
  - `autosaveOnChange`
  - `refChangeAutosaveIntervalS`
  - `excludedPresets`

## Architecture

The plugin uses a typical Obsidian plugin architecture with a single entrypoint class in `src/main.ts`. That class loads settings, registers the settings tab, registers a custom view, and exposes commands for opening the editor, refreshing presets, creating presets, saving, and toggling autosave.

The editor view in `src/views/PresetPanelView.ts` owns most of the UI and workflow logic. It talks to the VCPTavern API helper layer, maintains a local editor model, synchronizes source text with rendered preview, validates presets before save, and manages autosave behavior. Each rule supports **content segments** — sub-blocks of injection content with individual enable/disable toggles, stored as `rule.contentSegments[]` with backward compatibility for legacy `contentRaw` string format. Supporting modules provide API access, wiki-link parsing/expansion, and textarea suggestions for Obsidian-style references.

### ⚠️ Important: Dual Data Storage (Server vs. Local)

**This plugin cannot modify the server-side schema.** The VCPTavern backend is owned by VCPToolBox and is shared across multiple consumers. Therefore:

- **Server data**: Only fields that the server already understands should be sent to the server via `savePreset()`. The `_buildPresetForSave()` method in `PresetPanelView.ts` is responsible for stripping local-only fields before the save payload is constructed. Currently stripped fields include: `collapsed`, `height`, `_activeSegIdx`, `contentSegments`, and `contentRaw` (after wiki-link expansion).

- **Local data (`data.json`)**: Any plugin-specific fields that do not exist on the server must be persisted via Obsidian's built-in `loadData()` / `saveData()` mechanism, which writes to the plugin's local `data.json` file. The plugin's `_data` object in `main.ts` already hosts:
  - `settings` — plugin configuration persisted via `saveSettings()`
  - `presetRawStore` — local source-snippet cache for wiki-link expansion, keyed by `baseUrl::presetName`
  - `presetSegmentsStore` — rule-level content-segment enable/disable state, keyed by `baseUrl::presetName`

**Rule of thumb**: When adding a new feature that introduces new fields to a preset or rule, **never** add these fields directly to the server-side preset object. Instead:

1. Add the new fields as local-only properties on the editor's in-memory model.
2. Store/retrieve them through `loadData()` / `saveData()` in `main.ts`, using a new key in the `_data` object (e.g., `_data.myNewStore`).
3. In `_buildPresetForSave()`, ensure any local-only fields are **deleted** from the cloned preset before it is serialized to the server payload.

## Contributing

- Keep Obsidian API usage compatible with the declared minimum app version
- Prefer updating the existing view and helper modules instead of introducing parallel editor flows
- Run `npm run build` after changes to confirm the bundle still compiles
- Update `README.md` and this file when the plugin workflow, settings, or architecture changes
- **New fields must be local-only**: When adding feature-related fields to a preset or rule, they must be stored locally via `loadData()` / `saveData()` in `main.ts`, not sent to the server. Always update `_buildPresetForSave()` in `PresetPanelView.ts` to strip any local-only fields before the preset payload goes to the server. See the "Dual Data Storage" section in Architecture for details.

## License

No explicit license file was found in the repository. Check `package.json` and repository history before reusing or distributing the code.
