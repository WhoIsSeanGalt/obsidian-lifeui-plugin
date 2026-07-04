# LifeUI

**LifeUI** is an Obsidian plugin that replaces Dataview, QuickAdd, Kanban, Templater, and MetaEdit with a single native plugin for a full OKR workflow — no external plugin dependencies.

---

## What It Does

LifeUI renders interactive UI components as native Obsidian codeblocks. Drop a codeblock into any note and the plugin handles the rest:

- **`lifeui-kanban`** — Interactive kanban board scoped to the host note's place in the OKR hierarchy. Drag cards to update their `status` or `parent` property live.
- **`lifeui-progress`** — Live progress bar that reads the host note's properties and backlinked notes to compute completion. No Dataview required.
- **Creation commands** — Command palette wizards (`LifeUI: Create area`, `LifeUI: Create objective`, etc.) generate properly structured notes with all required properties and codeblocks injected.

---

## OKR Hierarchy

```
Area  →  Objective  →  Key Result  →  Project  →  Tasks
```

Each note type is identified by an `object` property in its YAML frontmatter.

| Note type   | `object` value | Purpose                              |
|-------------|----------------|--------------------------------------|
| Goals       | `goals`        | Top-level dashboard; kanban of Areas |
| Area        | `area`         | Life or work domain                  |
| Objective   | `objective`    | Outcome to achieve within an Area    |
| Key Result  | `key-result`   | Measurable milestone for an Objective|
| Project     | `project`      | Discrete body of work for a KR       |

---

## Note Structure

All notes use standard Obsidian YAML frontmatter. The minimum required property for the plugin to render correctly is `object`.

### Example: Objective

```yaml
---
aliases: ["Improve Cardio"]
object: objective
reason: Build sustainable fitness habits
status: activated
timespan: 2026-Q3
created: 2026-07-03
due: 2026-09-30
scheduled: ""
start: ""
done: ""
cancelled: ""
parent: "[[Health & Fitness]]"
---
```

### Example: Key Result

```yaml
---
aliases: ["Run 50km in July"]
object: key-result
status: activated
timespan: 2026-07
tracking: auto
progress: ""
target: ""
created: 2026-07-03
due: 2026-07-31
parent: "[[2026-07-03 Improve Cardio]]"
---
```

### Example: Project

```yaml
---
aliases: ["Running Plan Q3 2026"]
object: project
subtitle: Periodic overload plan for maximizing weekly distance
status: unprocessed
timespan: 2026-Q3
created: 2026-07-03
parent: "[[2026-07-03 Run 50km in July]]"
---
```

---

## Key Properties

| Property   | Notes                                                                                           |
|------------|-------------------------------------------------------------------------------------------------|
| `object`   | Required. Values: `goals`, `area`, `objective`, `key-result`, `project`                        |
| `aliases`    | Plain display name (used on kanban cards). For date-prefixed files, the first element stores the name without prefix. |
| `parent`   | Wikilink to parent note's **full basename** (including date prefix if present).                |
| `status`   | `unprocessed` · `prepared` · `blocked` · `activated` · `completed` · `discarded`              |
| `tracking` | Key Results only: `auto` (task rollup) or `manual` (`progress`/`target` properties)            |
| `created`  | Set automatically by creation commands (today's date, `YYYY-MM-DD`)                            |

Date fields (`due`, `scheduled`, `start`, `done`, `cancelled`) are Obsidian Tasks-compatible and optional.

---

## Filename Convention

Objective, Key Result, and Project notes are created with a `YYYY-MM-DD ` prefix (e.g. `2026-07-03 Improve Cardio.md`) so the file panel sorts chronologically. Area and Goals notes use plain names. The `aliases` property stores the plain name for clean display on kanban cards and in wikilinks.

---

## Parent Link Resolution

LifeUI resolves `parent` wikilinks using Obsidian's `metadataCache`. If a `parent` wikilink resolves to a single note, that note is the parent regardless of its folder. If two or more notes share the same basename or alias, LifeUI picks the candidate located in the expected parent folder (or any subfolder):

- Objectives expect their Area parent in `areasFolder`.
- Key Results expect their Objective parent in `objectivesFolder`.
- Projects expect their Key Result parent in `keyResultsFolder`.

If no disambiguating candidate exists, the parent link is treated as broken. Objectives with broken parent links appear in the **Uncategorized** column on the Goals board with a warning notice; Key Results and Projects with broken links do not appear on any parent board.

If a parent note exists outside its expected folder and a duplicate with the same basename exists inside the expected folder, children resolve to the in-folder parent and the out-of-folder parent's board will be empty.

## Edit and Preview Mode

- `lifeui-kanban` boards are fully interactive in **preview mode**. In **edit mode**, the board renders as a read-only preview — cards are visible and clickable, but not draggable.
- `lifeui-progress` bars render in both **edit and preview modes** because they are read-only.

## Installation

> LifeUI is not yet published to the Obsidian community plugin list. For now, install manually:

1. Download `main.js`, `manifest.json`, and `styles.css` from the latest release.
2. Copy them to `<your vault>/.obsidian/plugins/lifeui/`.
3. Enable **LifeUI** in Obsidian → Settings → Community Plugins.

---

## Quick Start

1. Run **LifeUI: Create or open goals** from the command palette to create or open your Goals dashboard note. If the file exists but is missing `object: goals`, `aliases`, or the `lifeui-kanban` codeblock, LifeUI offers a single repair action to add the missing elements.
2. Open the Goals note — a kanban board renders automatically.
3. Run **LifeUI: Create area** to add your first Area. It appears as a column on the Goals board.
4. Run **LifeUI: Create objective**, fill in a name, and assign it to your Area. It appears as a card.
5. Continue down the hierarchy with **Create key result** and **Create project**.
6. Add `lifeui-progress` codeblocks to any Objective or Key Result note to track progress live.

---

## Migrating from chhoumann's Goal/Project System

LifeUI is designed to replace the QuickAdd + Dataview + MetaEdit workflow demonstrated in [chhoumann's demo vault](https://github.com/chhoumann/quickadd). The core concepts map directly, but there are **three schema differences** you need to update in existing notes:

### 1. `object` property instead of `tags`

chhoumann's system uses `tags: goal` / `tags: project` to identify note types. LifeUI uses a dedicated `object` property instead — this avoids conflicts if you keep both systems running simultaneously.

**What to change:**

```yaml
# chhoumann (old)
tags: goal

# LifeUI (new)
object: objective
```

> If you want chhoumann's Dataview queries (which filter on `#goal` and `#project`) to keep working, you can add both: keep `tags: goal` and also add `object: objective`.

### 2. `parent` YAML property instead of `Goal::` inline field

chhoumann's projects link to their parent goal using an inline Dataview field written by a QuickAdd JS macro:

```
Goal:: [[2022-02-11 - Run 1000 km in 2022|Run 1000 km in 2022]]
```

LifeUI uses a plain YAML `parent` property instead:

```yaml
parent: "[[2022-02-11 - Run 1000 km in 2022]]"
```

**What to change:** Move the `Goal::` inline field value into a `parent:` YAML property. The LifeUI kanban board and progress codeblocks use `parent` for all hierarchy queries. The `Goal::` inline field can remain for Dataview compatibility — LifeUI ignores it. LifeUI does not write chhoumann-specific tags or fields; it reads the same `object` and `parent` conventions it writes itself.

### 3. Hierarchy root: `parent` links to Area, not directly to Goals dashboard

In chhoumann's system, projects link directly to goal notes and there is no intermediate "Area" layer above goals. LifeUI adds an **Area** layer at the top:

```
chhoumann:  Goal  →  Project
LifeUI:     Area  →  Objective  →  Key Result  →  Project
```

Your existing chhoumann **goal notes** map most naturally to LifeUI **Objectives** (add `object: objective` and a `parent` linking to an Area note). Your existing **project notes** map to LifeUI **Projects** (add `object: project` and update the `parent` to point to a Key Result).

### Compatibility summary

| chhoumann field             | LifeUI equivalent                    | Action required                                                       |
|-----------------------------|--------------------------------------|-----------------------------------------------------------------------|
| `tags: goal`                | `object: objective`                  | Add `object` property; keep `tags` if Dataview queries must keep working |
| `tags: project`             | `object: project`                    | Add `object` property                                                 |
| `Goal:: [[...]]` inline field | `parent: "[[...]]"` YAML property  | Copy value to `parent:` in frontmatter                                |
| *(no equivalent)*           | `object: area`                       | Create Area notes as the new top layer                                |
| `Progress:` / `Target:` on goal | `progress` / `target` on Key Result only | Move to KR notes; Objectives now auto-compute from KR `status`  |

---

## Development

```bash
pnpm install         # install dependencies
pnpm dev             # watch mode build → main.js
pnpm build           # production build → main.js
pnpm lint            # ESLint 9 check
pnpm lint:fix        # ESLint 9 auto-fix
```

See `AGENTS.md` for AI-assisted development setup.
