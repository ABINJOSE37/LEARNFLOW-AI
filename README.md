# LearnFlow AI

**LearnFlow AI** is a local-first, Obsidian-native learning planner and multi-goal management plugin. It helps students and self-learners turn goals or PDF syllabi into structured learning plans, organize study sessions on an interactive hourly timeline, link Markdown study notes with synced YAML frontmatter, and track daily streaks and progress—all inside Obsidian with no external server or database.

## Key Features

- **AI & Syllabus PDF Plan Generation**
  - Unified **Generate Learning Plan with AI** modal lets you choose between **From Goal & Topic (AI)** (with optional extra focus/instructions) or **From Syllabus PDF (AI)** (native Gemini `inlineData` PDF upload, no OCR required, Desktop & Mobile compatible).
  - Supports dynamic Gemini model selection (`gemini-3.5-flash-lite`, `gemini-2.5-flash`, `gemini-2.5-pro`) in plugin settings.
  - Generates ordered modules, topics, subtopics, importance (`High` / `Medium` / `Low`), difficulty (`Beginner` / `Intermediate` / `Advanced`), estimated hours, suggested learning activities, and prerequisite relationships.
- **3-View Obsidian-Native Dashboard**
  - Clean sidebar built with Obsidian's native CSS custom properties so it adapts seamlessly to any Light, Dark, or Community theme:
    - **Today** — Study Activity Heatmap, streak pills, SVG completion ring, 7-day rhythm bar chart, summary stats, goal-wise progress, daily/weekly activity, and quick actions.
    - **Goals & Plans** — Segmented sub-views for **All Goals**, **Learning Plan**, and **Linked Notes**.
    - **Calendar & Schedule** — Segmented sub-views for **Calendar** (`Month` | `Week` | `Day`) and **All Time Blocks**.
- **Context-Aware Right Side Panel**
  - Automatically detects when the active Markdown note is linked to a learning topic and switches into **Active Study Mode** with breadcrumbs, topic progress bar, status selector, interactive subtopic & activity checklists, and quick actions.
  - When no linked note is open, displays **Today's Study Plan** with completion checkboxes, quick postpone buttons, and a compact streak + today's sessions header strip.
- **Obsidian YAML Frontmatter Sync**
  - Newly created learning notes include standard YAML frontmatter (`learnflow_goal_id`, `learnflow_topic_id`, `goal`, `module`, `status`, `importance`, `difficulty`, `estimated_hours`, `tags: [learnflow-note]`).
  - Updating a topic's progress status automatically syncs the `status` field in all existing linked Markdown notes via Obsidian's `processFrontMatter()`.
- **Study Activity Heatmap & Streaks**
  - 16-week GitHub-style activity heatmap with tooltips, intensity levels (`0`–`4`), current/longest streak tracking, SVG circular progress ring, and a 7-day mini bar chart.
  - Combines live completion logs (`studyActivityLog`) with completed time blocks.
- **Day Planner-Style Hourly Timeline, Tour Mode & Auto-Cascade Rescheduling**
  - Switch smoothly between **Month**, **Week**, and **Day** views (`06:00`–`23:00` vertical timeline with a live red current-time indicator).
  - Full HTML5 **Drag & Drop** for rescheduling time blocks across days/hours (preserving duration with overlap validation) and pinning planned topics to specific dates.
  - **Tour Mode (Off-Days)** marks dates with `0h` capacity and shifts pending time blocks to the next available day while cascading dependent topics forward.
  - **Leave Day Capacity Override** lets you raise or lower study hours for a specific day to pull future topics forward or push them out automatically.
  - Quick **Postpone**, **Shift +1d**, and **Shift +1w** controls for effortless schedule adjustments while preserving completed sessions.
- **Live Status Bar Widget & Command Palette Shortcuts**
  - Status bar displays your active session, next upcoming session today, or current streak and daily completion count—updated every 60 seconds and immediately on save.
  - Includes commands for opening the Dashboard, Goals, Plans, Calendar & Schedule, Study Side Panel, toggling Today as an Off-Day, and Quick Add Study Time Block.

## Local-First Privacy Architecture

- **No backend server or external database.** All plugin state (`settings`, `goals`, `plans`, `timeBlocks`, `studyActivityLog`, `offDays`, `dailyCapacityOverrides`) is saved locally inside your vault at `.obsidian/plugins/learnflow-ai/data.json` via Obsidian's `loadData()` and `saveData()`.
- Your **Google Gemini API key** is stored locally in `data.json` (remember not to commit `data.json` to public repositories). It is sent only directly to Google's Gemini REST endpoint when you trigger AI plan generation.
- Learning notes are standard editable Markdown files inside your configured vault folder (`LearnFlow Notes` by default).

## Setup & Installation

1. Copy the built release files into your Obsidian vault plugin directory:
   ```text
   <YourVault>/.obsidian/plugins/learnflow-ai/
   ├── main.js
   ├── manifest.json
   └── styles.css
   ```
2. Open Obsidian → **Settings → Community plugins**, reload plugins, and enable **LearnFlow AI**.
3. Open **Settings → LearnFlow AI**:
   - Paste your **Google Gemini API Key** (from Google AI Studio).
   - Optionally choose your preferred **Gemini Model** (`gemini-3.5-flash-lite` default), **Default daily study hours**, **Preferred study start time**, and **Learning notes folder**.
4. Click the custom **LearnFlow** icon in the left ribbon (or run `Open LearnFlow AI Dashboard` from the Command Palette) to create your first goal and generate a learning plan.

## Development & Build

```bash
npm install
npm run typecheck
npm run build
```

- `npm run typecheck` — runs TypeScript checking (`tsc -noEmit -skipLibCheck`).
- `npm run build` — type-checks and bundles the production `main.js` using esbuild.
