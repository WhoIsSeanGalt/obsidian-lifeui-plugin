# LifeUI - Interactive OKR Workflow for Obsidian

**LifeUI provides a complete OKR (Objectives and Key Results) workflow system inside Obsidian with interactive kanban boards and progress bars—no external plugins required.**

> **⚠️ Important Compatibility Note:** LifeUI is inspired by Christian Houmann's OKR workflow system but is **not directly compatible** with existing chhoumann plugin setups. Users migrating from Dataview, QuickAdd, Kanban, Templater, and MetaEdit configurations will need to modify frontmatter properties, update queries, and adjust plugin settings. LifeUI uses its own native codeblock renderers and data model.

## 🎯 What LifeUI Replaces

- **Dataview queries** → Native `lifeui-board` and `lifeui-progress` codeblocks
- **QuickAdd commands** → Built-in LifeUI note creation commands
- **Kanban boards** → Interactive `lifeui-board` kanban views
- **Templater templates** → Inline note generation with optional template support
- **MetaEdit property management** → Automatic property handling via drag-and-drop

## 🚀 Quick Start

1. **Install LifeUI** from the Obsidian community plugins
2. **Create your first Area:** Use command palette → "LifeUI: New area"
3. **Add the Goals board:** Create a note with `object: goals` and add:
   
   \`\`\`lifeui-board
   \`\`\`

4. **Start building OKRs:** Drag cards between lanes, click to open notes, use creation commands

## 📋 Core Features

### 🎯 Interactive Kanban Boards (`lifeui-board`)

Embed fully interactive kanban boards in any note:

```markdown
---
object: goals
---

# My OKR System

\`\`\`lifeui-board
\`\`\`
```

**Board Types:**
- **Goals board** (`object: goals`) - Shows all Areas as columns with Objectives as cards
- **Area board** (`object: area`) - Status lanes for that Area's Objectives  
- **Objective board** (`object: objective`) - Status lanes for that Objective's Key Results
- **Key Result board** (`object: key-result`) - Status lanes for that KR's Projects

**Status Lanes:** Unprocessed → Prepared → Blocked → Activated → Completed → Discarded

### 📊 Progress Bars (`lifeui-progress`)

Real-time progress tracking in any note:

```markdown
\`\`\`lifeui-progress
\`\`\`
```

**Progress Types:**
- **Key Results:** Manual tracking (with +/- buttons) or automatic task completion
- **Objectives:** Completed Key Results percentage
- **Projects:** Task completion percentage

### 🏗️ Note Hierarchy

```
Area → Objective → Key Result → Project
```

Each note type is identified by its `object` property and automatically links to its parent via `parent` wikilinks.

## 📝 Note Creation Commands

All available via command palette (`Ctrl/Cmd+P`):

- **LifeUI: New area** - Create life domain areas
- **LifeUI: New objective** - Create objectives linked to areas  
- **LifeUI: New key result** - Create KRs linked to objectives
- **LifeUI: New project** - Create projects linked to KRs
- **LifeUI: New goals** - Create main goals dashboard

## ⚙️ Configuration

### Default Folder Structure
```
Areas/Focus/                    # Area notes
Pipelines/Goals/Objectives/     # Objectives  
Pipelines/Goals/Key Results/    # Key Results
Pipelines/Goals/Projects/       # Projects
Archives/Dashboards/Goals.md    # Goals dashboard
```

All folder paths are customizable in **Settings → LifeUI**.

### Optional Templates
LifeUI supports custom templates for each note type. Configure template paths in settings and LifeUI will use them instead of inline generation if the files exist.

## 🎨 Card Information

Each kanban card displays:
- **Title** (from aliases or filename)
- **Status** (for Objectives)
- **Reason/Subtitle** (Objectives/Projects)  
- **Date fields** (timespan, due, scheduled, start)
- **Mini progress bars** (showing child completion)
- **Child notes list** (clickable links)

## 🔄 Automatic Updates

- **Live updates:** Boards and progress bars update automatically when notes change
- **Drag-and-drop:** Move cards between lanes to update status/parent
- **Date tracking:** Moving to Completed/Discarded automatically sets done/cancelled dates
- **Mobile compatible:** Full touch support with 44px minimum touch targets

## 🛠️ Development

LifeUI is built with:
- TypeScript
- Obsidian Plugin API
- SortableJS for drag-and-drop
- Native HTML5 progress elements

## 📄 License

MIT License - see LICENSE file for details.

## 🙏 Credits & Inspiration

LifeUI would not exist without the prior work of:

- **Christian Houmann (chhoumann)** - The OKR workflow structure, note hierarchy, and property conventions that inspired this plugin
- **Obsidian Tasks plugin** - Date field conventions and task tracking standards
- **Obsidian Dataview** - Property-driven query model concepts
- **Obsidian Kanban plugin** - UI patterns for kanban boards
- **Obsidian** (Shida Li & Erica Xu) - The plugin API and codeblock renderer architecture

---

**LifeUI v0.0.1** by Sean Galt  
[GitHub Repository](https://github.com/WhoIsSeanGalt/obsidian-lifeui-plugin)
