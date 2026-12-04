# Flowchart symbols and quick "add next step" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Four flowchart symbols (terminator, input/output, subprocess, loop/preparation) as new shape element types,
a "Flowchart" toolbar fly-out, and a "+" at a selected shape's edges that adds a connected next step in one click.

**Architecture:** New types reuse `ShapePropertiesSchema` exactly like `DIAMOND` / `TRIANGLE` (no migration: `type`
is `VarChar(32)`). Pure geometry (outlines, text insets, hit shapes, next-step placement) lives in
`@board/canvas-engine`; the web app renders it with Konva and adds one editor command for the next step.

**Tech Stack:** TypeScript 6, Zod, NestJS (API rules), React + react-konva + Zustand (web), Vitest, Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-04-flowchart-symbols-design.md`

## Global Constraints

- Type names: `TERMINATOR`, `PARALLELOGRAM`, `SUBPROCESS`, `PREPARATION`; hit shapes `terminator`, `parallelogram`,
  `preparation` (subprocess hits as `rect`).
- Default size of all four: 160 × 120. Min size: 4 × 4 (like other shapes). `borderRadius` ignored.
- Geometry: terminator corner radius = height / 2; parallelogram slant = min(0.2 · width, height / 2), slanted to the
  right (top edge shifted right); subprocess inner lines at clamp(0.1 · width, 8, 24) from each short side;
  preparation point depth = min(0.2 · width, height / 2).
- Next step: gap 80 world units; at most 20 free-spot steps; "+" ≈ 20 px on screen, ≈ 16 px outside the edge;
  hidden when the edge is < 40 px on screen, rotation ≠ 0, multi-selection, locked, read-only, or during any
  interaction other than `IDLE`.
- Next-step sources: `STICKY_NOTE`, `RECTANGLE`, `ELLIPSE`, `DIAMOND`, `TRIANGLE` and the four new types.
- UI copy in English. Labels: "Start / end", "Input / output", "Subprocess", "Loop"; button "Flowchart"; diamond
  tooltip "Diamond (decision)".
- Shared packages are ESM (`.js` in relative imports). No `any`. Pin nothing new — no new dependencies.
- Plan/progress notes in Polish; this plan, spec and code comments in English.

## Review Focus

- Source inside a frame: the new step must stay in that frame (not be pushed out by the frame's own box) — test in
  Task 5.
- Source already connected to the right ("no" branch drawn): its connector must not count as an obstacle — test in
  Task 4 (connectors excluded) and Task 5.
- Undo right after "+": one undo removes both the step and the connector, redo restores both — test in Task 5.
- Typing into a new parallelogram/hexagon: editor text box matches the drawn text box (same insets) — test in
  Task 3 (`textInsets` used by both renderer and overlay).
- Old boards and copy/paste: existing shapes render and hit exactly as before — existing tests must stay green; a
  copy of a new symbol keeps its type — test in Task 2.

---

### Task 1: Contracts and API accept the new types

**Files:**

- Modify: `packages/contracts/src/canvas/elements.ts` (`ShapeElementTypeSchema`, `ELEMENT_MIN_SIZE`, the type →
  properties map near line 376)
- Modify: `packages/contracts/src/enums/canvas.ts` (`CanvasElementTypeSchema`)
- Modify: `apps/api/src/modules/canvas/domain/element-rules.ts` (`ELEMENT_TYPES` and any per-type rules there)
- Test: `packages/contracts/src/canvas/elements.test.ts`, `apps/api/src/modules/canvas/domain/canvas-element.spec.ts`,
  `apps/api/test/canvas.int-spec.ts`

**Interfaces:**

- Produces: `ShapeElementType` = `'RECTANGLE' | 'ELLIPSE' | 'DIAMOND' | 'TRIANGLE' | 'TERMINATOR' | 'PARALLELOGRAM' |
'SUBPROCESS' | 'PREPARATION'`; `EditableElementType` includes them (it spreads the shape schema).

- [ ] **Step 1: Failing tests**
  - contracts: `it.each(['TERMINATOR','PARALLELOGRAM','SUBPROCESS','PREPARATION'])` parses a full element of that
    type with valid shape properties; `ELEMENT_MIN_SIZE[type]` equals `{ width: 4, height: 4 }`.
  - API unit: creating a `CanvasElement` of type `TERMINATOR` with shape properties succeeds; `isElementType('PREPARATION')`
    is true.
  - Integration (`canvas.int-spec.ts`): create a `PARALLELOGRAM` through the operations endpoint, update its text,
    read the board — type and text round-trip.
- [ ] **Step 2: Run** `pnpm --filter @board/contracts test` and `pnpm --filter @board/api test` — expect FAIL on the
      new cases.
- [ ] **Step 3: Extend the type lists** in the files above. `zod-element-type-rules.spec.ts` (API) must keep contracts
      and API lists equal — update whatever it compares.
- [ ] **Step 4: Run** contracts + API unit tests, then `pnpm test:integration` — expect PASS.
- [ ] **Step 5: Keep the web app compiling:** add the four types to the web's exhaustive switches and `Record`s over
      `EditableElementType` / `BoxElementType` as temporary fall-through to `RECTANGLE` behaviour (Task 3 replaces
      them). Run `pnpm typecheck` — PASS.
- [ ] **Step 6: Commit** `feat(contracts,api): flowchart symbol element types`

### Task 2: Engine geometry for symbols and hit testing

**Files:**

- Create: `packages/canvas-engine/src/flowchart.ts`, `packages/canvas-engine/src/flowchart.test.ts`
- Modify: `packages/canvas-engine/src/types.ts` (`HitShape`), `packages/canvas-engine/src/hit-test.ts`,
  `packages/canvas-engine/src/hit-test.test.ts`, `packages/canvas-engine/src/index.ts`

**Interfaces:**

- Produces:
  - `type HitShape = 'rect' | 'ellipse' | 'diamond' | 'triangle' | 'terminator' | 'parallelogram' | 'preparation'`
  - `parallelogramSlant(width: number, height: number): number`
  - `preparationDepth(width: number, height: number): number`
  - `subprocessInset(width: number): number`
  - `polygonPoints(shape: 'parallelogram' | 'preparation', width: number, height: number): number[]` — flat
    `[x0, y0, x1, y1, …]` in local coordinates, clockwise from top-left.

- [ ] **Step 1: Failing tests** (`flowchart.test.ts`):
  - `parallelogramSlant(160, 120) === 32`; `parallelogramSlant(400, 60) === 30` (capped at height / 2).
  - `preparationDepth(160, 120) === 32`; `preparationDepth(400, 60) === 30`.
  - `subprocessInset(160) === 16`; `subprocessInset(40) === 8`; `subprocessInset(1000) === 24`.
  - `polygonPoints('parallelogram', 160, 120)` equals `[32, 0, 160, 0, 128, 120, 0, 120]`.
  - `polygonPoints('preparation', 160, 120)` equals `[32, 0, 128, 0, 160, 60, 128, 120, 32, 120, 0, 60]`.
  - `hit-test.test.ts`, box 160 × 120 at origin, rotation 0: `terminator` — `(2, 2)` false, `(80, 2)` true,
    `(2, 60)` true; `parallelogram` — `(2, 2)` false, `(158, 118)` false, `(80, 60)` true; `preparation` —
    `(2, 2)` false, `(2, 60)` true, `(80, 60)` true.
- [ ] **Step 2: Run** `pnpm --filter @board/canvas-engine test` — FAIL.
- [ ] **Step 3: Implement** the helpers in `flowchart.ts`; extend `hitTestBox`: `terminator` = stadium (rect with
      radius h/2 on the left/right ends; for w < h use radius w/2 on top/bottom), `parallelogram` / `preparation` =
      point-in-convex-polygon on `polygonPoints` of the (tolerance-grown) box. Export from `index.ts`.
- [ ] **Step 4: Run** the engine tests — PASS (existing hit tests unchanged).
- [ ] **Step 5: Commit** `feat(canvas-engine): flowchart symbol geometry and hit shapes`

### Task 3: Web model and rendering of the symbols

**Files:**

- Modify: `apps/web/src/features/canvas/model/element-model.ts` (`DEFAULT_SIZE`, `TEXT_PADDING` → `textInsets`,
  `ELEMENT_LABEL`, `hitShapeOf`, `isTextElementType`, `textOf`, `describeElement`, `colorPropertyOf`,
  `currentColor`, `paletteFor`, element creation switch)
- Modify: `apps/web/src/features/canvas/components/elements/element-body.tsx` (`ShapeBody`, type switch)
- Modify: `apps/web/src/features/canvas/components/editor/text-editor-overlay.tsx` (padding),
  `apps/web/src/features/canvas/utils/text-measure.ts` (uses `TEXT` padding), properties panel
  (`components/properties-panel/properties-panel.tsx` — treat the new types like `DIAMOND`)
- Modify: `apps/web/src/features/canvas/export/export-scene.tsx` only if it switches on type
- Test: `apps/web/src/features/canvas/model/element-model.test.ts`

**Interfaces:**

- Consumes: Task 2 helpers and `HitShape`.
- Produces: `textInsets(type: TextElementType, width: number, height: number): { x: number; y: number }` replacing
  `TEXT_PADDING` (base padding per type unchanged: sticky 12, text 4, shapes 8; new symbols add their horizontal
  inset: terminator height / 4, parallelogram slant, subprocess inner-line offset, preparation point depth).

- [ ] **Step 1: Failing tests** (`element-model.test.ts`):
  - `DEFAULT_SIZE.TERMINATOR` … `PREPARATION` all `{ width: 160, height: 120 }`.
  - `hitShapeOf('TERMINATOR') === 'terminator'`, `'PARALLELOGRAM' → 'parallelogram'`, `'PREPARATION' → 'preparation'`,
    `'SUBPROCESS' → 'rect'`.
  - `textInsets('RECTANGLE', 160, 120)` equals `{ x: 8, y: 8 }`; `textInsets('PARALLELOGRAM', 160, 120)` equals
    `{ x: 40, y: 8 }`; `textInsets('TERMINATOR', 160, 120)` equals `{ x: 38, y: 8 }`; `textInsets('SUBPROCESS', 160,
120)` equals `{ x: 24, y: 8 }`; `textInsets('STICKY_NOTE', 200, 200)` equals `{ x: 12, y: 12 }`.
  - Creating each new type gives the same default shape properties as `createElement('RECTANGLE', …)`.
  - `isTextElementType('PREPARATION')` is true; `ELEMENT_LABEL.TERMINATOR === 'Start / end'`.
  - Clone (`cloneElements` in `editor-commands.test.ts`) of a `SUBPROCESS` keeps `type: 'SUBPROCESS'`.
- [ ] **Step 2: Run** `pnpm --filter @board/web test element-model` — FAIL.
- [ ] **Step 3: Implement** model changes; replace every `TEXT_PADDING[...]` use with `textInsets(...)` — Konva
      `Text` gets `padding={0}` and `x/y/width/height` shrunk by the insets; the overlay applies the same insets
      (× zoom) as left/right and top/bottom padding.
- [ ] **Step 4: Render** in `ShapeBody`: `TERMINATOR` → `Rect` with `cornerRadius = min(height, width) / 2`;
      `PARALLELOGRAM` / `PREPARATION` → closed `Line` with `polygonPoints`; `SUBPROCESS` → `Rect` plus two
      vertical `Line`s at `subprocessInset(width)` from each side, same stroke and dash as the outline.
- [ ] **Step 5: Run** `pnpm --filter @board/web test` and `pnpm typecheck` — PASS.
- [ ] **Step 6: Commit** `feat(web): render flowchart symbols`

### Task 4: Engine placement for the next step

**Files:**

- Create: `packages/canvas-engine/src/next-step.ts`, `packages/canvas-engine/src/next-step.test.ts`
- Modify: `packages/canvas-engine/src/index.ts`

**Interfaces:**

- Consumes: `Rect`, `AnchorSide` from `types.ts` / `connector.ts`.
- Produces:
  - `NEXT_STEP_GAP = 80`, `NEXT_STEP_MAX_TRIES = 20`
  - `oppositeSide(side: AnchorSide): AnchorSide`
  - `nextStepRect(source: Rect, side: AnchorSide, obstacles: readonly Rect[]): Rect` — same size as `source`,
    centred on the source's axis, first candidate `gap` away on `side`; while it intersects any obstacle, move by
    `gap + size` along the side's direction; after `NEXT_STEP_MAX_TRIES` return the last candidate.

- [ ] **Step 1: Failing tests:**
  - source `{x:0,y:0,width:160,height:120}`, `right`, no obstacles → `{x:240,y:0,width:160,height:120}`.
  - `bottom` → `{x:0,y:200,…}`; `left` → `{x:-240,y:0,…}`; `top` → `{x:0,y:-200,…}`.
  - obstacle `{x:250,y:10,width:50,height:50}`, `right` → `{x:480,y:0,…}`.
  - obstacles filling every candidate on the right → result `x === 240 + 19 * 240`.
  - `oppositeSide('top') === 'bottom'`, `oppositeSide('left') === 'right'`.
- [ ] **Step 2: Run** engine tests — FAIL.
- [ ] **Step 3: Implement** using `rectsIntersect` from `geometry.ts`.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(canvas-engine): next step placement`

### Task 5: `addNextStep` editor command

**Files:**

- Modify: `apps/web/src/features/canvas/model/editor-commands.ts`
- Modify: `apps/web/src/features/canvas/model/element-model.ts` (export `NEXT_STEP_SOURCE_TYPES` and
  `isNextStepSource(type)`)
- Test: `apps/web/src/features/canvas/model/editor-commands.test.ts`

**Interfaces:**

- Consumes: `nextStepRect`, `oppositeSide` (Task 4); `createElement`, `createConnectorElement`, `newElementContext`.
- Produces: `addNextStep(sourceId: string, side: AnchorSide): CanvasElement | null` — returns the new step or null
  (no edit rights, source missing/locked/not a source type/rotated).

- [ ] **Step 1: Failing tests** (store set up as in the existing tests):
  - Source `RECTANGLE` 160 × 120 at (0,0) with fill `#bfdbfe`, stroke width 4, text "A"; `addNextStep(id, 'right')`
    → a new `RECTANGLE` at (240, 0), 160 × 120, same `fillColor` / `strokeWidth` / `textColor` / `fontSize`, text
    `''`; a `CONNECTOR` with `source = { elementId: id, anchor: 'right' }`, `target = { elementId: newId, anchor:
'left' }`; selection = `[newId]`; interaction = `{ mode: 'EDITING_TEXT', elementId: newId }`.
  - One `undo()` removes both new elements; `redo()` restores both.
  - Source inside a frame → new step has the frame as `parentId` and is not pushed away by the frame.
  - Source in a group → new step's `parentId` is the group.
  - An existing connector from the source to the right does not shift the new step; a sticky note at (260, 20) does
    (new x = 480).
  - Locked source, rotated source (rotation 15), `TEXT` source, read-only session → returns null, nothing added.
- [ ] **Step 2: Run** `pnpm --filter @board/web test editor-commands` — FAIL.
- [ ] **Step 3: Implement**: obstacles = bounding rects of visible elements excluding the source, `FRAME`, `GROUP`,
      `CONNECTOR`, `FREEHAND`; new element copies the source's properties with empty text and the source's
      `parentId`; connector via `createConnectorElement` with order key above the step; both added with one
      `canvas().add([step, connector])`; then select and set `EDITING_TEXT`; switch the active tool to `select`.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(web): add next step command`

### Task 6: "+" buttons in the selection layer

**Files:**

- Create: `apps/web/src/features/canvas/components/layers/next-step-handles.tsx`
- Modify: `apps/web/src/features/canvas/components/layers/selection-layer.tsx` (render `<NextStepHandles />`)
- Test: `apps/web/src/features/canvas/components/layers/next-step-handles.test.tsx`

**Interfaces:**

- Consumes: `addNextStep`, `isNextStepSource` (Task 5); `anchorPoint` (engine); viewport zoom.
- Produces: `nextStepHandleCentres(box: Box, zoom: number): Record<AnchorSide, Point> | null` (exported from the
  component file for testing; null when an edge is < 40 px on screen or rotation ≠ 0).

- [ ] **Step 1: Failing tests:**
  - `nextStepHandleCentres({x:0,y:0,width:160,height:120,rotation:0}, 1)` → right centre `(160 + 16 + 10, 60)`,
    top `(80, -26)`.
  - zoom 0.2 (edge 24 px) → null; rotation 15 → null.
  - Rendering with one selected `TERMINATOR`, `IDLE`, edit rights → 4 handles; two selected / locked / read-only /
    `EDITING_TEXT` / `TEXT` element → none.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** Konva `Group`s (circle ≈ 20 px on screen: radius `10 / zoom`, stroke `ACCENT`, white
      fill, "+" made of two lines) at the centres; `onPointerDown` stops propagation (no marquee / drag start),
      `onClick` calls `addNextStep`; hover cursor `pointer`.
- [ ] **Step 4: Run** web tests — PASS.
- [ ] **Step 5: Commit** `feat(web): next step handles`

### Task 7: Tools and the "Flowchart" fly-out

**Files:**

- Modify: `apps/web/src/features/canvas/stores/tool-store.ts` (`ToolId` + `'terminator' | 'parallelogram' |
'subprocess' | 'preparation'`)
- Modify: `apps/web/src/features/canvas/tools/index.ts` (`createTool(...)` for each)
- Modify: `apps/web/src/features/canvas/stores/tool-style-store.ts` (persisted `flowchartTool`, default
  `'terminator'`, schema `z.enum([...])`, setter `setFlowchartTool`)
- Create: `apps/web/src/features/canvas/components/toolbar/flowchart-menu.tsx` (+ small inline SVG icons per symbol)
- Modify: `apps/web/src/features/canvas/components/toolbar/tool-bar.tsx` (render `<FlowchartMenu />` after the shapes
  group; diamond label "Diamond (decision)")
- Test: `apps/web/src/features/canvas/components/toolbar/flowchart-menu.test.tsx`,
  `apps/web/src/features/canvas/stores/tool-style-store.test.ts`

**Interfaces:**

- Consumes: `setTool` (editor-commands), `useToolStyleStore`.
- Produces: `FLOWCHART_TOOLS: ReadonlyArray<{ id: FlowchartToolId; type: ShapeElementType; label: string; role:
string }>` with labels from Global Constraints and roles "Start or end of the flow", "Read or print data", "Call
  a defined procedure", "Repeat or prepare".

- [ ] **Step 1: Failing tests:**
  - Button `Flowchart` shows the last used symbol's icon (`data-symbol="terminator"` by default); `aria-pressed`
    true while any of the four tools is active.
  - Click opens `role="menu"` with four `menuitem`s named by label; picking "Loop" sets active tool `preparation`,
    stores `flowchartTool = 'preparation'`, closes the menu, focus returns to the button.
  - Keyboard: ArrowDown/ArrowUp move focus between items, Enter picks, Escape closes; click outside closes.
  - Stored style with an unknown `flowchartTool` falls back to defaults (existing `load` behaviour).
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** the menu as an absolutely positioned panel to the right of the button (no new
      dependency; `@board/ui` has no popover), same `buttonClass` styling; only rendered for editors.
- [ ] **Step 4: Run** web tests + `pnpm typecheck` — PASS.
- [ ] **Step 5: Commit** `feat(web): flowchart toolbar menu`

### Task 8: End-to-end check, docs

**Files:**

- Modify: `apps/web/e2e/stack/advanced-editor.spec.ts`
- Modify: `docs/IMPLEMENTATION_PLAN.md` (8b.2 checked, "Następny krok"), `docs/PROGRESS.md` (new 8b.2 section in
  Polish: zrobione, weryfikacja z liczbami testów, odstępstwa)

- [ ] **Step 1: Playwright test** "flowchart: symbol, next step, reload": open a board, Flowchart → "Start / end",
      click on the canvas, type "Start", Escape; click the right "+" handle (canvas coordinates from the element
      box); type "Read input"; reload, wait for `html[data-hydrated="true"]`; assert 2 elements of types `TERMINATOR`
      and a connector attached to both (via the element list or the store exposed for tests, as existing specs do).
- [ ] **Step 2: Run** `pnpm --filter @board/web test:e2e:stack` with the Compose stack up — PASS.
- [ ] **Step 3: Full CI set:** `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build` and
      `pnpm test:integration` — all PASS; record counts.
- [ ] **Step 4: Manual check** on the dev stack: each symbol renders, text fits inside, hit-testing corners, "+"
      in a frame, undo, PNG export of a chart — note anything not checked.
- [ ] **Step 5: Update docs** and commit `docs: 8b.2 flowchart symbols done`
