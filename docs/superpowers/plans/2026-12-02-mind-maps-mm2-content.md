# Mind maps MM2 – Content Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Topics carry notes (Markdown), markers, labels, hyperlinks, images and style overrides. Maps get two more
layouts (`LOGIC_LEFT`, `TREE`), themes, branch colouring and line styles. A Format / Markers / Notes panel and
search make it usable for learning and planning.

**Architecture:**

- The MM1 contracts are extended with new optional topic fields. Defaults keep stored MM1 rows valid, so no data
  rewrite is needed.
- `UPDATE_TOPIC.changes` and `UPDATE_MAP.changes` gain the new fields.
- Rendering data (themes, marker catalogue) lives in `@board/mindmap-engine` as plain data. Icons are drawn
  originally in `@board/ui`.
- Markdown is rendered with a sanitizing renderer (no raw HTML).

**Tech Stack:** as MM1, plus one Markdown renderer for React. Proposed: `react-markdown`. At execution time check the
latest version's peer `react` range against 19.3.1 and its ESM/SSR compatibility, pin it exactly, and keep raw HTML
disabled (the default). If it does not fit, write a minimal renderer for the supported subset instead (headings,
lists, bold/italic, code, links) and record the choice in `PROGRESS.md`.

**Spec:** `docs/superpowers/specs/2026-12-02-mind-maps-design.md`, part **MM2**. Read the MM1 plan
(`2026-12-02-mind-maps-mm1-foundation.md`) for the names this plan extends.

## Global Constraints

- Everything in the MM1 plan's Global Constraints applies.
- Limits:
  - note ≤ 20 000 chars
  - ≤ 10 labels per topic, each 1..50 chars, unique ignoring case
  - hyperlink: `WebUrlSchema` (http/https, ≤ 2 048)
  - image: an asset of **the same board** in `READY` state, display width 16..800
- A topic has at most one marker per marker group.
- Topic style fields are all optional overrides of the theme:
  - `fill` and `borderColor`: `#rrggbb` or `null` = theme
  - `textColor`
  - `shape`: `RECT | ROUNDED | ELLIPSE | UNDERLINE | NONE`
  - `fontSize`: 10..48
  - `bold` and `italic`
- Marker artwork must be original. Do not copy XMind icon images.
- No HTML from notes is ever injected. Note links open with `rel="noopener noreferrer"` and `target="_blank"`, and
  only `http(s)` and `mailto` links are allowed.

## Review Focus

1. **A note with hostile content** (`<script>`, `javascript:` links, `<img onerror>`) renders inert text or a dropped
   link. Tested in Task 4 (`note-view.test.tsx`).
2. **Old MM1 topics.** Topics written before MM2 (with no new fields) load, render and update. The snapshot fills in
   the defaults. Tested in Task 1 (contracts) and Task 2 (integration: a row inserted with the MM1 column set).
3. **An image asset deleted or from another board.** Adding it is rejected with `ASSET_NOT_USABLE`. A topic whose
   asset later disappears renders a "missing image" placeholder and does not break the layout. Tested in Task 2 and
   Task 5.
4. **Search on a large map.** Search on a 2 000-topic map with collapsed branches and Polish diacritics (`zolw`
   finds `żółw`, case-insensitive) expands the ancestors of the current hit only and selects it. Tested in Task 3
   (`search.test.ts`) and Task 6.
5. **Switching layout or theme repeatedly.** It is one undoable step, does not alter `side` of root children, and
   `LEFT`/`RIGHT` sides survive a round trip `MAP → TREE → MAP`. Tested in Task 3 (layout) and Task 5 (history).

---

### Task 1: Contracts – topic content, style, map appearance

**Files:**

- Modify: `packages/contracts/src/enums/mindmap.ts`
- Modify: `packages/contracts/src/mindmaps/topics.ts`
- Modify: `packages/contracts/src/mindmaps/operations.ts`
- Modify: `packages/contracts/src/mindmaps/mindmaps.test.ts`
- Create: `packages/contracts/src/mindmaps/markers.ts`

**Interfaces:**

- Produces:
  - `MindMapLayoutSchema` adds `LOGIC_LEFT` and `TREE`.
  - New enums:
    - `LineStyleSchema = z.enum(['CURVED','STRAIGHT','ELBOW'])`
    - `BranchColoringSchema = z.enum(['NONE','RAINBOW'])`
    - `TopicShapeSchema = z.enum(['RECT','ROUNDED','ELLIPSE','UNDERLINE','NONE'])`
    - `ThemeIdSchema = z.enum(['default','dark','minimal','colourful','business'])`
  - Markers:
    - `MARKER_GROUPS`: a const record of group → marker ids. `MarkerIdSchema` is an enum of all ids, e.g.
      `priority-1`..`priority-9`, `task-0`, `task-25`, `task-50`, `task-75`, `task-100`, `task-cancelled`,
      `flag-red|orange|yellow|green|blue|purple`, `star-…` (same six colours), `person-…`, `arrow-up|down|left|right`,
      `symbol-question|idea|warning|check|cross|heart`.
    - `markerGroupOf(id)`.
  - `MindMapTopicSchema` adds (all with defaults):
    - `note: string ≤ 20000 = ''`
    - `markers: MarkerId[] = []`, refined to at most one per group
    - `labels: string[] = []`
    - `hyperlink: WebUrl | null = null`
    - `image: { assetId, width } | null = null`
    - `style: TopicStyle = {}`
  - `MindMapSettingsSchema` adds `theme = 'default'`, `branchColoring = 'NONE'` and `lineStyle = 'CURVED'`.
  - `UPDATE_TOPIC.changes` adds the six fields above. `UPDATE_MAP.changes` adds `theme`, `branchColoring` and
    `lineStyle`.

- [ ] **Step 1: Write failing tests:**
  - `MindMapTopicSchema.parse(mm1Topic)` fills the defaults.
  - Markers `['priority-1','priority-2']` are rejected (same group).
  - 11 labels are rejected.
  - Labels `A` and `a` are rejected.
  - A `javascript:` hyperlink is rejected.
  - Style `fontSize: 49` is rejected.
  - `UPDATE_MAP` with `theme: 'dark'` parses.
- [ ] **Step 2: Run and confirm failure.**
  - Run: `pnpm --filter @board/contracts test -- mindmaps`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and confirm pass;** then build contracts.
- [ ] **Step 5: Commit.** `git commit -m "feat(contracts): mind map topic content and appearance"`

### Task 2: API – persist and validate content

**Files:**

- Modify: `apps/api/prisma/schema/mindmaps.prisma`:
  - `note text default ''`
  - `markers varchar(32)[] default []`
  - `labels varchar(50)[] default []`
  - `hyperlink varchar(2048) null`
  - `image jsonb null`
  - `style jsonb default '{}'`
  - map: `theme`, `branch_coloring`, `line_style` with defaults
- Create: migration `mindmap_content`
- Modify: `apps/api/src/modules/mindmaps/domain/topic.ts`
- Modify: `apps/api/src/modules/mindmaps/domain/topic.spec.ts`
- Modify: `apps/api/src/modules/mindmaps/domain/mind-map.ts`
- Modify: the application handler (`UPDATE_TOPIC` / `UPDATE_MAP` branches)
- Modify: the repositories and read model mapping
- Modify: `apps/shared` port if needed (see the image check below)
- Test: `apps/api/test/mindmaps.int-spec.ts`

**Interfaces:**

- Consumes: Task 1 schemas.
- Produces:
  - `Topic.update(changes: TopicChanges, actorId, now)` replaces `rename`, and `rename` delegates to it.
  - `MindMap.update(changes: MindMapChanges, expectedVersion, now)` replaces `changeLayout`.
  - Image check: before applying `image`, the handler calls a port `ASSET_LOOKUP.find(assetId)` →
    `{ boardId, status } | null`.
    - If `apps/api/src/shared/application/module-ports.ts` has no such port yet, add
      `AssetDirectory { find(assetId) }`, implemented in the assets module and exported like `BOARD_DIRECTORY`.
    - The check rejects with `TopicAssetNotUsableException` (RULE_VIOLATION, `ASSET_NOT_USABLE`) unless
      `boardId === map's board && status === 'READY'`.

- [ ] **Step 1: Write failing tests.**
  - Domain: `update({ note })` bumps the version; `update({})` is impossible (the contract forbids it).
  - Integration:
    - Setting note, markers, labels, hyperlink and style round-trips through the snapshot and changes.
    - An image asset from another board → 422/409 `ASSET_NOT_USABLE` (match the HTTP status the error contract maps
      `RULE_VIOLATION` to).
    - A READY asset of the same board succeeds.
    - A raw `sql` insert of an MM1-shaped topic row (only MM1 columns) appears in the snapshot with defaults.
- [ ] **Step 2: Run and confirm failure.**
  - Run: `pnpm --filter @board/api test -- mindmaps && pnpm --filter @board/api test:integration -- mindmaps`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and confirm pass.**
- [ ] **Step 5: Commit.** `git commit -m "feat(mindmaps): topic content, style and map appearance"`

### Task 3: Engine – layouts LOGIC_LEFT and TREE, line styles, themes, search

**Files:**

- Modify: `packages/mindmap-engine/src/layout/logic.ts`
- Create: `packages/mindmap-engine/src/layout/tree.ts`
- Modify: `packages/mindmap-engine/src/layout/index.ts`
- Modify: `packages/mindmap-engine/src/layout/connectors.ts`
- Create: `packages/mindmap-engine/src/themes.ts`
- Create: `packages/mindmap-engine/src/search.ts`
- Tests next to each file

**Interfaces:**

- Produces:
  - `layoutMindMap` accepts the 5 layouts plus `options.lineStyle`.
    - `TREE`: children are stacked below the parent, indented by `indent = 24`. The connector is an elbow from the
      parent's left-bottom.
    - `LOGIC_LEFT` mirrors `LOGIC_RIGHT`.
    - Layouts other than `MAP` ignore `side`, but never modify it.
  - `connectorPath(parent, child, direction, lineStyle)`:
    - `STRAIGHT` gives 2 points.
    - `ELBOW` gives orthogonal points.
    - `CURVED` is the MM1 bezier.
  - Themes:
    - `THEMES: Record<ThemeId, Theme>`.
    - `Theme { background; levels: { root; main; sub; floating }: { fill; borderColor; textColor; shape; fontSize; bold; lineColor; lineWidth }; rainbow: string[8] }`.
    - `resolveTopicStyle(theme, level, branchIndex, branchColoring, override): ResolvedStyle`. With `RAINBOW`, the
      line and border colour come from `rainbow[branchIndex % 8]` of the root child the topic descends from.
    - Contrast: every theme's `textColor` against `fill` is ≥ 4.5:1.
  - Search:
    - `searchTopics(topics, query): string[]`: ids in document order (depth-first by order).
    - Matches title, note and labels.
    - Case-insensitive and diacritic-insensitive (NFD plus stripping `\p{M}`, with `ł` → `l` mapped explicitly).
    - An empty query gives `[]`.

- [ ] **Step 1: Write failing tests:**
  - The MM1 layout invariants (no overlap, order, determinism) extended to `LOGIC_LEFT` and `TREE`.
  - `TREE` children have `x = parent.x + indent`.
  - `resolveTopicStyle` with `RAINBOW` gives the same colour for a whole branch.
  - A contrast test over all themes.
  - `searchTopics(…, 'zolw')` finds `Żółw`; `'ł'` matches `l`.
  - The layout round trip `MAP → TREE → MAP` gives deep-equal boxes.
- [ ] **Step 2: Run and confirm failure.**
  - Run: `pnpm --filter @board/mindmap-engine test`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and confirm pass;** then build.
- [ ] **Step 5: Commit.** `git commit -m "feat(mindmap-engine): more layouts, line styles, themes, search"`

### Task 4: UI – marker icons and note rendering

**Files:**

- Create: `packages/ui/src/components/marker-icon.tsx` (SVG paths per `MarkerId`, original artwork; `size` prop)
- Create: `apps/web/src/features/mindmaps/components/note-view.tsx` (+ `.test.tsx`)
- Create: `apps/web/src/features/mindmaps/components/note-editor.tsx`
- Modify: `apps/web/package.json` (Markdown renderer, pinned, after the checks in Tech Stack)

**Interfaces:**

- Produces:
  - `MarkerIcon({ id: MarkerId; size?: number })`: an SVG.
  - `markerImage(id, size): HTMLImageElement`: cached, built from the same SVG, for Konva.
  - `NoteView({ markdown })`: sanitized render.
  - `NoteEditor({ value, onCommit, readOnly })`: a textarea with Edit / Preview tabs. It commits on blur and on
    Mod+Enter. One commit is one undo step.

- [ ] **Step 1: Write failing tests:**
  - `NoteView` with `<script>alert(1)</script>` renders the text and creates no `script` element.
  - `[x](javascript:alert(1))` renders no `href` with `javascript:`.
  - `**bold**` renders `<strong>`.
- [ ] **Step 2: Run and confirm failure.**
  - Run: `pnpm --filter @board/web test -- note-view`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and confirm pass.**
- [ ] **Step 5: Commit.** `git commit -m "feat(ui,web): marker icons and safe note rendering"`

### Task 5: Web – topic rendering with content, Format panel, images

**Files:**

- Modify: `apps/web/src/features/mindmaps/components/topic-node.tsx`
- Modify: `apps/web/src/features/mindmaps/model/measure-topic.ts`
- Create: `apps/web/src/features/mindmaps/components/side-panel/{side-panel,format-tab,markers-tab,notes-tab,labels-editor,hyperlink-editor}.tsx`
- Create: `apps/web/src/features/mindmaps/model/topic-image.ts` (upload via the existing asset flow, `RequestAssetUploadRequest` with the map's `boardId`)
- Modify: `apps/web/src/features/mindmaps/components/mindmap-toolbar.tsx` (layout select with 5 options, Theme menu)
- Modify: `apps/web/src/features/mindmaps/stores/mindmap-store.ts`
  - `updateTopics(ids, changes)` and `updateSettings(changes)` are one history step each.
- Tests: `measure-topic.test.ts`, `mindmap-store.test.ts`, `mindmap-history.test.ts`, `topic-diff.test.ts`

**Interfaces:**

- Consumes: Tasks 1, 3, 4. The asset upload helpers already used by the canvas image tool (find them in
  `features/canvas/hooks/use-media-input.ts` / `services/media.ts`; reuse them, do not duplicate).
- Produces:
  - `measureTopic(topic, resolvedStyle)` now accounts for:
    - a marker row before the title (16 px per marker + 4 px gap)
    - a label chip row below
    - an image above the title, scaled to `image.width`
    - note and link indicator icons after the title
    - font size, bold and italic
  - `diffTopic` sends changed content fields in `UPDATE_TOPIC.changes`.
  - The side panel (toggle button in the toolbar, persisted in `localStorage`) has these tabs:
    - Format: topic shape, fill, border, text colour, font size, bold, italic, `Reset style`; map layout, theme,
      branch colouring, line style.
    - Markers: a grid per group. Clicking toggles; a marker in the same group replaces the current one.
    - Notes.
  - Labels and hyperlink are edited in popovers opened from the panel or by shortcut. Clicking a link icon opens the
    URL in a new tab.
  - A missing image (404 on content) renders a grey box with a broken-image icon at the stored width.
- Shortcuts added to `resolveMindMapShortcut`:
  - `setPriority n` (Mod+1..9; Mod+0 clears)
  - `openNote` (Mod+Shift+N)
  - `editLabels` (Mod+L)
  - `editHyperlink` (Mod+K)
- Before binding each, check that it does not clash with the browser on Chrome, Firefox and Safari (Mod+L focuses
  the address bar when the page does not `preventDefault`; ensure the handler calls it). Note the final keys in the
  shortcuts dialog.

- [ ] **Step 1: Write failing tests:**
  - Measurement grows by the marker row width when markers are present.
  - The store: `updateTopics([a,b], { markers })` is one undo step restoring both.
  - Selecting `priority-3` when `priority-1` is set replaces it.
  - The diff of a style change gives `UPDATE_TOPIC` with only `style`.
  - Shortcut tests for Mod+1 and Mod+0.
  - Theme switch, then undo, restores the previous theme.
  - A layout switch never changes `side`.
- [ ] **Step 2: Run and confirm failure.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and confirm pass;** then `pnpm --filter @board/web build`.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): mind map topic content, format panel and images"`

### Task 6: Web – search; E2E; docs

**Files:**

- Create: `apps/web/src/features/mindmaps/components/search-bar.tsx` (+ `.test.tsx`)
- Modify: the keyboard hook (Mod+F opens search; Enter / Shift+Enter go next / previous; Esc closes)
- Modify: `apps/web/e2e/stack/mindmap.spec.ts`
- Modify: `docs/API.md`, `docs/DATABASE.md`, `docs/DOMAIN_MODEL.md`, `docs/IMPLEMENTATION_PLAN.md` (tick MM2),
  `docs/PROGRESS.md`

**Interfaces:**

- Search behaviour:
  - It uses `searchTopics` and shows `n / total`.
  - Going to a hit selects it and centres the viewport on it.
  - Hits inside collapsed branches are revealed by expanding the collapsed ancestors **locally only**. Search
    expansion is temporary: it is not saved to view state, and it is undone when search closes, unless the user
    edits inside it.
  - It works in the outline view too.

- [ ] **Step 1: Write failing tests:**
  - Component: `zolw` finds `Żółw` inside a collapsed branch. After Esc the branch is collapsed again.
  - E2E:
    - Add a note with Markdown, reload, and the preview shows bold text.
    - Mod+1 shows the priority marker.
    - Switching the theme to Dark persists after reload.
    - Uploading an image (fixture PNG) shows it in the topic.
- [ ] **Step 2: Run and confirm failure.**
  - Run: `pnpm --filter @board/web test -- search-bar` and the stack E2E as in MM1 Task 13.
- [ ] **Step 3: Implement**, and update the docs (Polish notes in the plan and progress files).
- [ ] **Step 4: Run the full check.**
  - Run: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm test:integration`,
    then the stack E2E.
  - Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): mind map search; docs: phase 8c MM2"`
