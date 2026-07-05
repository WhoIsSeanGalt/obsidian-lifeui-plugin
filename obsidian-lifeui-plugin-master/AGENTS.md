# AGENTS

This project uses specialized AI agent skills for development.

<skills_system priority="1">

## Available Skills

<!-- SKILLS_TABLE_START -->
<usage>
When users ask you to perform tasks, check if any of the available skills below can help complete the task more effectively. Skills provide specialized capabilities and domain knowledge.

How to use skills:
- Read skill: `cat ./.agent/skills/<skill-name>/SKILL.md`
- The skill content will load with detailed instructions on how to complete the task
- Skills are stored locally in ./.agent/skills/ directory

Usage notes:
- Only use skills listed in <available_skills> below
- Do not invoke a skill that is already loaded in your context
- Each skill invocation is stateless
</usage>

<available_skills>

<skill>
<name>obsidian-dev</name>
<description>Core development patterns for Obsidian plugins. Load when editing src/main.ts, implementing features, handling API calls, or managing plugin lifecycle.</description>
<location>project</location>
</skill>

<skill>
<name>obsidian-ops</name>
<description>Operations, syncing, versioning, and release management for Obsidian projects. Load when running builds, syncing references, bumping versions, or preparing for release.</description>
<location>project</location>
</skill>

<skill>
<name>obsidian-ref</name>
<description>Technical references, manifest rules, file formats, and UX guidelines for Obsidian. Load when checking API details, manifest requirements, or UI/UX standards.</description>
<location>project</location>
</skill>

<skill>
<name>project</name>
<description>Project-specific architecture, maintenance tasks, and unique conventions for this repository. Load when performing project-wide maintenance or working with the core architecture.</description>
<location>project</location>
</skill>

</available_skills>
<!-- SKILLS_TABLE_END -->

</skills_system>

## Project Metadata
- **Project**: Obsidian Plugin
- **Package Manager**: pnpm
- **Primary Commands**: `pnpm build`, `pnpm lint`, `pnpm dev`, `pnpm lint:fix`

## Core Policies
- **CRITICAL**: Never perform automatic git operations. AI agents must not execute `git commit`, `git push`, or any command that automatically stages or commits changes without explicit user approval.

## Terminology
- Use **"properties"** when referring to YAML metadata at the top of Markdown files.
- **"Markdown"** is a proper noun and must always be capitalized.

## Project Overview

- **Type**: Obsidian Plugin (production)
- **Purpose**: LifeUI — replaces Dataview, QuickAdd, Kanban, Templater, and MetaEdit with a single native Obsidian plugin providing interactive kanban boards, progress bars, and OKR note creation commands for a full Area → Objective → Key Result → Project workflow
- **Status**: Active development — P0 codeblocks (`lifeui-kanban`, `lifeui-progress`) implemented; P1 creation commands and settings tab pending
- **Key Features**:
  - `lifeui-kanban` codeblock: Goals board (Area columns) + status-based boards (6 fixed lanes in 3 stacked groups) driven by host note's `object` property
  - `lifeui-progress` codeblock: manual KR (up/down), auto KR (task rollup), Objective (KR count), Project (task count)
  - Shared note-level debounced listener registry (`NoteListenerRegistry`) — one listener per host note, shared across all codeblocks in that note
  - SortableJS drag-and-drop with mobile `forceFallback` and edge-scroll support
  - ESLint 9 with `obsidianmd.configs.recommended` (exact parity with Obsidian Review Bot)
  - `.ref/` folder architecture (gitignored symlinks to central reference repos)
  - `src/utils/settings-compat.ts` — backward-compatible `SettingGroup` wrapper using `requireApiVersion('1.11.0')`

## Architecture

- **Primary Stack**: TypeScript, esbuild, ESLint 9
- **Key Directories**: `src/kanban/` (kanban codeblock), `src/progress/` (progress codeblock), `src/commands/` (creation commands — pending), `src/utils/` (shared utilities), `scripts/` (build/lint helpers), `.agent/skills/` (AI skills), `.ref/` (reference symlinks, gitignored)
- **Entry Point**: `src/main.ts` → compiled to `main.js` in root
- **Settings Pattern**: `src/settings.ts` contains both the `LifeUIPluginSettings` interface and `LifeUISettingTab` class; uses `createSettingsGroup()` from `src/utils/settings-compat.ts` for `SettingGroup` API 1.11.0+ support with fallback
- **Shared Utils**: `src/utils/fm-str.ts` — canonical `fmStr()` helper (no local duplicates); `src/utils/parent-resolver.ts` — wikilink resolution + child note queries; `src/utils/note-listener.ts` — shared debounced listener registry; `src/utils/settings-compat.ts` — `SettingGroup` compat wrapper
- **CSS**: Single stylesheet at `styles.css` in root — all classes prefixed `lifeui-`, Obsidian native CSS variables only, no inline styles in TS
- **Drag library**: SortableJS (locked after spike — proven desktop + mobile touch support inside codeblock renderer)
- **OKR data model**: Note type identified by `object` YAML property; parent links via `[[basename]]` wikilinks; status stored lowercase; `aliases[0]` used as display name

## Project-Specific Conventions

- **Settings grouping**: Always use `createSettingsGroup(containerEl)` (no heading for first group) instead of `new Setting(containerEl)` directly
- **Naming**: Classes use PascalCase; plugin class is `LifeUIPlugin`; settings interface is `LifeUIPluginSettings`
- **Imports**: All Obsidian API imports from `'obsidian'`; internal imports use relative paths
- **Frontmatter helpers**: Always use `fmStr()` from `src/utils/fm-str.ts` to safely coerce unknown frontmatter values to string — never duplicate this helper locally
- **CSS**: All classes must be prefixed `lifeui-`; no `!important`; no inline styles in TypeScript (use `el.addClass()` / `el.createDiv({ cls: '...' })`); no global Obsidian selector overrides; no duplicate selectors
- **Unused params**: Prefix unused codeblock processor parameters with `_` (e.g., `_source`)

## Maintenance Tasks

- `pnpm build` — production build to `main.js` in root
- `pnpm dev` — watch mode build
- `pnpm lint` / `pnpm lint:fix` — ESLint 9 check/fix
- `pnpm obsidian-dev-skills` — refresh `.agent/skills/` from the OpenSkills package
- Re-run `scripts\setup-ref-links.bat` to refresh `.ref/` symlinks after cloning on a new machine

## Project-Specific References
These repos are symlinked in `.ref/` for this project (in addition to the 6 core Obsidian repos):

### Plugins (`.ref/plugins/`)
- **obsidian-contextual-typography** — https://github.com/mgmeyers/obsidian-contextual-typography
- **obsidian-dataview** — https://github.com/blacksmithgu/obsidian-dataview
- **quickadd** — https://github.com/chhoumann/quickadd
- **obsidian-kanban** — https://github.com/obsidian-community/obsidian-kanban
- **MetaEdit** — https://github.com/chhoumann/MetaEdit
- **obsidian-ui-tweaker** — https://github.com/davidvkimball/obsidian-ui-tweaker — Reference for `SettingGroup` usage patterns, settings tab architecture, and UI/UX conventions
- **obsidian-tasks** — https://github.com/obsidian-tasks-group/obsidian-tasks — Task management plugin reference for task parsing, query patterns, and task checkbox conventions

### Themes (`.ref/themes/`)
- **obsidian-minimal** — https://github.com/kepano/obsidian-minimal
