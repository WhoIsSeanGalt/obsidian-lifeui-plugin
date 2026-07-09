---
name: project
description: Project-specific architecture, maintenance tasks, and unique conventions. Load when performing project-wide maintenance or working with the core architecture.
---

# Project Context

LifeUI is a single Obsidian plugin that replaces Dataview, QuickAdd, Kanban, Templater, and MetaEdit with native codeblock-rendered UI for a full OKR workflow (Areas → Objectives → Key Results → Projects).

## Purpose

Provide LifeUI-specific architectural context that differs from general Obsidian plugin patterns.

## When to Use

Load this skill when:
- Understanding how the codeblock processors, listener registry, and creation commands interact.
- Adding a new board type, card field, or creation command.
- Debugging re-render, drag-and-drop, or property-write issues.
- Following project-specific naming and CSS conventions.

## Project Overview

- **Plugin ID**: `lifeui` | **Name**: `LifeUI` | **Author**: Sean Galt
- **Primary Stack**: TypeScript 5.8.3 → esbuild (CJS, `es2018`) | pnpm 10.20.0 | ESLint 9 + `obsidianmd.configs.recommended` | SortableJS for drag-and-drop
- **Min App Version**: `1.7.0`; `SettingGroup` (1.11.0+) guarded in `src/utils/settings-compat.ts`
- **CSS**: Obsidian native CSS custom properties only (`styles.css` in root); all classes prefixed `lifeui-`; no `!important`; no inline styles in TS
- **No network requests** — fully vault-local

## Note Hierarchy & Data Model

```
Area  →  Objective  →  Key Result  →  Project
```

Each note type is identified by its `object` YAML property (case-insensitive, normalized to lowercase at read time). The `parent` property stores a canonical basename wikilink (e.g. `[[2026-07-03 Improve Cardio]]`), resolved via `metadataCache.getFirstLinkpathDest()`.

- **Area**: `object: area` — no `parent`, no `status`, no date fields other than `created`
- **Objective**: `object: objective` — `parent` → Area; `status` (6 lanes); date fields
- **Key Result**: `object: key-result` — `parent` → Objective; `status`; `tracking: manual|auto`; `progress`, `target`, `direction: up|down`
- **Project**: `object: project` — `parent` → Key Result; `status`; date fields
- **Goals dashboard**: `object: goals` — no `parent`; hosts the top-level Goals board

**Status lanes** (all 6 always shown when board has cards): `unprocessed`, `prepared`, `blocked`, `activated`, `completed`, `discarded`

**Filename convention**: Objective/KR/Project notes use `YYYY-MM-DD ` date prefix; Area/Goals use plain name. `aliases[0]` is always the display name.

## Core Architecture

### Codeblock Processors

Two processors are registered in `src/main.ts` via `registerMarkdownCodeBlockProcessor`:

- **`lifeui-progress`** — `src/progress/progress-block.ts` — dispatches on host `object` to render a `<progress>` bar with label row. Manual KR bars include `+`/`−` step buttons that call `adjustProgress()` → `processFrontMatter`.
- **`lifeui-board`** — `src/board/board-block.ts` — dispatches on host `object` to render one of: Goals board (Area columns + Uncategorized), status board (3-group layout: Unprocessed shelf / Pipeline row / Outcomes row), or Project breadcrumb-only view.

Both processors use `MarkdownRenderChild` + `NoteListenerRegistry` for lifecycle and re-render.

### Shared Note-Level Listener (`src/utils/note-listener.ts`)

`NoteListenerRegistry` maintains a single debounced listener (≥300ms) per host file path. All codeblocks in the same note share one listener; each registers a render callback. The registry also tracks dependency paths (child note paths the board renders) and re-fires when any dependency changes. Listeners are unregistered on `vault.on('delete')` and on `MarkdownRenderChild.onunload()`.

### Property Reads & Writes

- **Read**: `app.metadataCache.getFileCache(file)` → `cache.frontmatter` (never manual YAML parsing)
- **Write**: `app.fileManager.processFrontMatter(file, fm => { ... })` exclusively — all drag results, `+`/`−` button presses, parent-picker selections, and creation commands write through this API
- **Path normalization**: `normalizePath()` from `'obsidian'` applied to all folder/file paths from settings

### Drag-and-Drop

SortableJS with `forceFallback: true` on mobile. Two Sortable groups:
- `'goals-board'` — cards draggable between Area columns; writes `parent` wikilink
- `'status-board'` — cards draggable between all 6 status lanes; writes `status` (and `done`/`cancelled` for terminal lanes)

Snap-back on `processFrontMatter` failure: original lane stored in a closure at `onStart`; on catch, `evt.from.insertBefore(cardEl, ...)` restores position. Edge-scroll via `pointermove` + `requestAnimationFrame` during drag on both board types.

### Parent Resolution (`src/utils/parent-resolver.ts`)

`resolveChildNotes(plugin, hostFile, childType)` iterates all markdown files and matches those whose `parent` wikilink resolves (via `metadataCache.getFirstLinkpathDest`) to `hostFile`. Used by both board and progress renderers.

### Rename Handler (`src/utils/rename-handler.ts`)

Registered in `main.ts` via `vault.on('rename')`. When a note is renamed, finds all notes whose `parent` wikilink basename matches the old name and rewrites their `parent` to the new basename via `processFrontMatter`.

### Creation Commands (`src/commands/`)

One file per command in `kebab-case.ts`. All commands use `WizardModal` (`wizard-modal.ts`) with a step-progress Lucide icon indicator. Wizards:
- `create-goals.ts` — create/open Goals file; repair modal for missing `object`/`aliases`/codeblock
- `create-area.ts` — 2-step: Name → Link Objectives
- `create-objective.ts` — 5-step: Name → Reason → Timetable → Area picker → Link Key Results
- `create-key-result.ts` — 5-step: Name → Tracking → Timetable → Objective picker → Link Projects
- `create-project.ts` — 4-step: Name → Subtitle → Timetable → KR picker

All commands use inline generation by default (properties + codeblock injection via `buildNoteContent()` in `note-creation.ts`); template override path is settable per note type in plugin settings.

### Settings (`src/settings.ts`)

`LifeUIPluginSettings` / `DEFAULT_SETTINGS` with 10 keys (5 folder paths + 5 template paths). All `camelCase`. `LifeUISettingTab` uses `createSettingsGroup()` from `settings-compat.ts` (guards `SettingGroup` behind `requireApiVersion('1.11.0')`).

## Key Files

| File | Role |
|---|---|
| `src/main.ts` | Plugin lifecycle; registers both codeblock processors and creation commands |
| `src/board/board-block.ts` | `lifeui-board` renderer — Goals board, status boards, project breadcrumb, card builders, SortableJS setup |
| `src/progress/progress-block.ts` | `lifeui-progress` renderer — all bar types, `adjustProgress()`, `renderError()` |
| `src/utils/note-listener.ts` | `NoteListenerRegistry` — shared debounced listener per host file |
| `src/utils/parent-resolver.ts` | `resolveChildNotes()`, `extractWikilinkTarget()` |
| `src/utils/rename-handler.ts` | `vault.on('rename')` handler — rewrites `parent` wikilinks on file rename |
| `src/utils/fm-str.ts` | `fmStr()` — safe string coercion for YAML property values |
| `src/utils/settings-compat.ts` | `createSettingsGroup()` with `SettingGroup` version guard |
| `src/settings.ts` | Plugin settings interface, defaults, settings tab |
| `src/commands/note-creation.ts` | Shared note content builder, `buildParentWikilink()`, `findParentCandidates()` |
| `styles.css` | Full CSS design system — all `lifeui-` classes; kanban, progress bar, mobile layout |
| `manifest.json` | `id: lifeui`, `minAppVersion: 1.7.0`, `isDesktopOnly: false` |

## Project-Specific Conventions

- **CSS**: All classes `lifeui-*`; mobile layout uses `.is-mobile` body class (not `.is-desktop` — use `:not(.is-mobile)` instead); 44×44 px minimum touch targets
- **Window context**: `containerEl.ownerDocument` for persistent codeblock UI; `activeDocument` for transient modal/command DOM events
- **Event debounce**: ≥300ms on all `metadataCache.on('changed')` and `vault.on('modify')` handlers
- **ESLint**: `obsidianmd/ui/sentence-case` configured with `acronyms: ["OKR", "KR", "Q1", "Q2", "Q3", "Q4"]`; no `eslint-disable` without `-- reason` comment
- **Codeblock name**: The registered processor name is `lifeui-board` (not `lifeui-kanban` — the PRD uses "kanban" conceptually but the actual codeblock fence is `lifeui-board`)

## Maintenance Tasks

```
pnpm build          # compile src/ → main.js via esbuild
pnpm dev            # watch mode
pnpm lint           # ESLint 9 — must pass with zero errors before commit
node scripts/version-bump.mjs <version>   # bump version in manifest.json + versions.json + package.json
```

The compiled `main.js` + `manifest.json` + `styles.css` are symlinked (or copied) into `Sample Vault/.obsidian/plugins/lifeui/` for local testing.

## Reference Symlinks (`.ref/`)

All symlinks point to `C:\Users\Sean\Development\.ref\obsidian-dev\`. Key refs:
- `.ref/obsidian-api` — Obsidian TypeScript API types
- `.ref/obsidian-developer-docs` — official developer docs
- `.ref/DemoVault` — chhoumann PleaseWork demo vault (chhoumann-compatible vault for coexistence testing)
- `.ref/plugins/obsidian-kanban` — kanban plugin reference
- `.ref/plugins/obsidian-tasks` — tasks plugin reference (date field conventions)
