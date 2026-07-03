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

- **Type**: Obsidian Plugin (template / starter)
- **Purpose**: AI-assisted sample plugin template ("Plus" edition) demonstrating Obsidian plugin fundamentals with integrated AI agent tooling, ESLint 9, and a `.ref`-based reference management system
- **Status**: Template / starter project — not a production plugin with end-user features
- **Key Features**:
  - Ribbon icon, modal, and settings tab as baseline Obsidian API examples
  - OpenSkills `.agent/skills/` system for context-aware AI assistance
  - ESLint 9 with `obsidianmd.configs.recommended` (exact parity with Obsidian Review Bot)
  - `.ref/` folder architecture (gitignored symlinks to central reference repos)
  - `src/utils/settings-compat.ts` — backward-compatible `SettingGroup` wrapper using `requireApiVersion('1.11.0')`

## Architecture

- **Primary Stack**: TypeScript, esbuild, ESLint 9
- **Key Directories**: `src/` (plugin code), `scripts/` (build/lint helpers), `.agent/skills/` (AI skills), `.ref/` (reference symlinks, gitignored)
- **Entry Point**: `src/main.ts` → compiled to `main.js` in root
- **Settings Pattern**: `src/settings.ts` contains both the `LifeUIPluginSettings` interface and `LifeUISettingTab` class; uses `createSettingsGroup()` from `src/utils/settings-compat.ts` for `SettingGroup` API 1.11.0+ support with fallback

## Project-Specific Conventions

- **Settings grouping**: Always use `createSettingsGroup(containerEl)` (no heading for first group) instead of `new Setting(containerEl)` directly
- **Naming**: Classes use PascalCase; plugin class is `LifeUIPlugin`; settings interface is `LifeUIPluginSettings`
- **Imports**: All Obsidian API imports from `'obsidian'`; internal imports use relative paths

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
