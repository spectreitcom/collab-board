# Mind maps MM2b – Styles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** More built-in themes (7), more map options (branch colouring modes, spacing, line width, tapered branches,
font family, background pattern) and more topic options (shapes, border width/style, text alignment/decoration,
branch line colour/width, colour palette).

**Spec:** `docs/superpowers/specs/2026-12-03-mind-map-styles-design.md` (all values and semantics are defined there —
read it first), on top of `2026-12-02-mind-maps-design.md` and the MM2 plan.

**Branch / worktree:** `feat/mind-map-styles` in `.claude/worktrees/mind-map-styles`, branched from `main` at
`a4fc424`. MM3 is being built **in parallel** on `feat/mind-maps` (another session): keep changes to shared files
(contracts `topics.ts` / `operations.ts`, `format-tab.tsx`, `topic-node.tsx`, `map-view.tsx`, `apply-mindmap-operations.ts`)
minimal and local, prefer new files, do not reformat or reorder untouched code.

## Global Constraints

- Everything in the MM1 / MM2 plans' Global Constraints applies (AGENTS.md: layering, strict TS, no `any`, tests next
  to code, UI copy in English, plan/progress notes in Polish).
- No new npm dependencies; no web fonts (system font stacks only).
- The server validates and stores; all drawing logic stays in `@board/mindmap-engine` (pure) and `apps/web`.
- Old data stays valid: every new field has a default in the contracts (snapshot, changes, journal, offline queue).

## Review Focus

1. **Old maps** (rows / journal entries / offline queue entries without the new fields) load with the defaults and
   look exactly as before (`NORMAL` spacing and line width reproduce today's numbers; `SANS` is today's font stack;
   theme `borderWidth` reproduces today's 1.5 px).
2. **Line override inheritance**: a topic's `lineColor`/`lineWidth` applies to its whole branch; a descendant's own
   override wins; clearing it (null) falls back to the ancestor, then colouring, then theme.
3. **Shapes contain content**: for every new shape the content rectangle lies inside the outline (unit-tested).
4. **Contrast**: every theme passes the existing contrast tests; `contrast` theme ≥ 7 : 1; `RAINBOW_FILL` picks the
   text colour with the higher contrast.
5. **Undo/redo and sync** of the new settings/style fields behave like the existing ones (one step per change).

---

### Task 1: Contracts

- [x] Done (commit 81308a8).

**Files:** `packages/contracts/src/enums/mindmap.ts`, `packages/contracts/src/mindmaps/topics.ts`,
`packages/contracts/src/mindmaps/operations.ts`, `packages/contracts/src/mindmaps/mindmaps.test.ts`.

- `ThemeIdSchema` adds `pastel`, `midnight`, `graphite`, `forest`, `ocean`, `sunset`, `contrast`.
- `BranchColoringSchema` adds `MONO`, `LEVEL`, `RAINBOW_FILL`.
- `TopicShapeSchema` adds `DIAMOND`, `HEXAGON`, `CAPSULE`, `PARALLELOGRAM`, `CLOUD`.
- New enums: `MapSpacingSchema` (`COMPACT|NORMAL|SPACIOUS`), `MapLineWidthSchema` (`THIN|NORMAL|THICK`),
  `MapFontFamilySchema` (`SANS|SERIF|MONO|HANDWRITTEN`), `BackgroundPatternSchema` (`NONE|DOTS|GRID`),
  `BorderStyleSchema` (`SOLID|DASHED|DOTTED`), `TextAlignSchema` (`LEFT|CENTER|RIGHT`).
- `TopicStyleSchema` adds optional `borderWidth` (int 0..8), `borderStyle`, `textAlign`, `underline`, `strikethrough`,
  `lineColor` (`TopicColorSchema.nullable()`), `lineWidth` (0.5..12, multiple of 0.5, nullable). Export the limits as
  constants (`TOPIC_BORDER_WIDTH_MAX`, `TOPIC_LINE_WIDTH_MIN/MAX`).
- `MindMapSettingsSchema` adds with defaults `spacing='NORMAL'`, `lineWidth='NORMAL'`, `taperedBranches=false`,
  `fontFamily='SANS'`, `backgroundPattern='NONE'`; `DEFAULT_MAP_APPEARANCE` and `MapChangesSchema` add the same keys.
- Tests: an MM2-shaped settings object parses with the new defaults; each new enum value parses; `borderWidth: 9`,
  `lineWidth: 0.3` / `0.75` / `13`, `lineColor: 'red'` are rejected; `UPDATE_MAP` with `{ spacing: 'COMPACT' }` parses.
- Run `pnpm --filter @board/contracts test && pnpm --filter @board/contracts build`. Commit
  `feat(contracts): mind map style options`.

### Task 2: Engine – themes, colouring, line inheritance, spacing, tapered outline

- [x] Done (commit 2477640).

**Files:** `packages/mindmap-engine/src/themes.ts` (+ test), `packages/mindmap-engine/src/layout/*` or a new
`packages/mindmap-engine/src/spacing.ts` (+ test), new `packages/mindmap-engine/src/tapered.ts` (+ test),
`packages/mindmap-engine/src/index.ts`.

- Seven new themes (character in the spec). `Theme` gains `accent`, `patternColor`; `ThemeLevelStyle` gains
  `borderWidth` (existing themes: 1.5 everywhere, so the drawing is unchanged). Keep the type mirrors in sync with the
  contracts (structural, no dependency).
- `resolveTopicStyle` takes a single input object:
  `{ theme, level, depth, branchIndex, branchColoring, lineWidthScale, override, inheritedLine }` where
  `inheritedLine = { color: string | null, width: number | null }` from the nearest ancestor override. Implements the
  colouring modes and line precedence from the spec; `ResolvedStyle` adds `borderWidth`, `borderStyle`, `textAlign`,
  `underline`, `strikethrough`. Update the existing callers/tests (the only runtime caller is
  `apps/web/src/features/mindmaps/model/use-layout.ts` — Task 4 adapts it; keep the web build compiling by adapting the
  call minimally in this task).
- Helpers: `LINE_WIDTH_SCALE`, `spacingLayoutOptions(spacing): Required<Pick<LayoutOptions,'hGap'|'vGap'|'levelGap'>>`
  (defaults × 0.6 / 1 / 1.5, rounded), `readableTextOn(fill)` (`#ffffff` or `#111827`).
- `taperedOutline(connector, startWidth, endWidth): number[]` — closed polygon `[x, y, …]` around the connector path
  (CURVED sampled into ≥ 24 segments, STRAIGHT/ELBOW as polylines), width interpolated along the length.
- Tests (TDD): each colouring mode; override precedence incl. inherited line; `NORMAL` spacing equals today's defaults;
  theme invariants for all 12 themes (+ `contrast` ≥ 7 for text/fill, text/background and border/background);
  tapered outline starts `startWidth` wide and ends `endWidth` wide and is symmetric around a straight connector.
- Run `pnpm --filter @board/mindmap-engine test && pnpm --filter @board/mindmap-engine build`. Commit
  `feat(mindmap-engine): themes, branch colouring modes, spacing and tapered branches`.

### Task 3: API – persist the new map settings

- [x] Done (commit 89e74e3).

**Files:** `apps/api/prisma/schema/mindmaps.prisma`, new migration `mindmap_styles` (columns `spacing`, `line_width`,
`font_family`, `background_pattern` as `VarChar(16)` with defaults, `tapered_branches boolean default false`; update
the column doc comments incl. `theme` / `branch_coloring` value lists), `domain/mind-map.ts` (+ spec), the
repositories, read model, journal settings mapping and `application/views.ts` (+ spec), `apps/api/test/mindmaps.int-spec.ts`.

- `MindMap` props/defaults/getters for the five settings; `changes()`/`update()` already generic — verify.
- Topic style fields need no migration (JSON); verify `style` round-trips the new fields.
- Tests: domain `update({ spacing: 'COMPACT' })` bumps the version, equal value is a no-op; integration: `UPDATE_MAP`
  with all five new settings round-trips through snapshot and changes; a topic style with all new fields round-trips;
  a journal entry stored with MM2-shaped settings maps with defaults.
- Run `pnpm --filter @board/api db:generate && pnpm --filter @board/api test -- mindmaps && pnpm --filter @board/api test:integration -- mindmaps`.
  Commit `feat(mindmaps): persist map style settings`.

### Task 4: Web model – appearance, measuring, shapes

- [x] Done (commit a3502d2).

**Files:** `apps/web/src/features/mindmaps/model/use-layout.ts`, `model/measure-topic.ts`, `model/topic-theme.ts`,
new `model/topic-shapes.ts` (+ test), `stores/mindmap-store.ts`, `history/mindmap-history.ts`, `model/topic-content.ts`,
the offline-queue adoption / normalisation (`sync/mindmap-adoption.ts` and friends) and their tests.

- `MapAppearance` adds the five settings; store, history (settings pick lists), `topic-content.ts` keys and queue
  normalisation fill the defaults.
- `computeMapLayout`: passes depth, `lineWidthScale` and the inherited line override (walk from the root) to
  `resolveTopicStyle`; layouts with `spacingLayoutOptions(spacing)`; returns `spacing`/layout options needed by the
  renderer (e.g. the `TREE` indent used by `topic-node.tsx`'s `controlCentre`, which today reads
  `DEFAULT_LAYOUT_OPTIONS`).
- `FONT_STACKS: Record<MapFontFamily, string>` in `topic-theme.ts` (`SANS` = today's `TOPIC_FONT_FAMILY`); measuring
  uses the map's font (label chips too). Style cache key includes the new inputs.
- `topic-shapes.ts`: `shapeBox(shape, contentWidth, contentHeight) → { width, height, contentX, contentY }` (extra
  room per shape) and `shapeOutline(shape, width, height)` (closed points or an SVG path for `CLOUD`). Measuring uses
  `shapeBox`. Test: content rect inside the outline for every shape (point-in-polygon on the four corners).
- Tests: `computeMapLayout` with `COMPACT` is smaller than `NORMAL`; a line override on a main topic colours its
  grandchildren's connectors; history undo of a `spacing` change restores `NORMAL`; adopting an MM2 queue entry fills
  the defaults.
- Run `pnpm --filter @board/web test -- mindmaps && pnpm --filter @board/web typecheck`. Commit
  `feat(web): mind map style model, fonts and shapes`.

### Task 5: Web rendering

- [x] Done (commit 3c9f610, 5ec7806).

**Files:** `components/topic-node.tsx` (+ test), `components/map-view.tsx`, `components/topic-editor-overlay.tsx`
(+ test).

- `TopicShape` draws the new shapes from `shapeOutline`, with `borderWidth` (0 = no stroke) and dash patterns
  (`DASHED` `[3w, 2w]`, `DOTTED` `[w, 1.5w]` round caps).
- Title text: `align` from `textAlign`, `textDecoration` from underline / strikethrough, font family from the map.
- Connectors: when `taperedBranches`, connectors leaving the root are a closed filled `Line` from `taperedOutline`
  (3× → 1× the resolved line width); others unchanged. Line width/colour from the resolved style (inheritance).
- Background pattern: CSS background on the canvas container (`radial-gradient` dots / `linear-gradient` grid in
  `theme.patternColor`), size and position following zoom and pan.
- The inline title editor mirrors font family, alignment and decoration.
- Tests: topic node renders a dashed border and underline; editor overlay uses the map font and alignment.
- Commit `feat(web): draw mind map shapes, borders, tapered branches and background patterns`.

### Task 6: Web UI – Format panel

- [x] Done (commit c8625ea, 4736073).

**Files:** `components/side-panel/format-tab.tsx` (+ new small components in `side-panel/`, e.g. `theme-picker.tsx`,
`color-palette.tsx`), `side-panel/side-panel.tsx`, tests.

- Map section: theme picker grid (12 themes; preview = background, root fill, main border, three rainbow dots; label
  below; `aria-pressed`), branch colouring select (5 modes with English labels), spacing and line width segmented
  controls, tapered branches checkbox, font select, background pattern select.
- Topic section: shape select with the new shapes, border width (0–8) and style, text align (3 toggle buttons),
  underline / strikethrough toggles, branch line colour and width with "Reset" (null), and a colour palette (theme
  rainbow + neutrals) above every colour input (fill, border, text, line).
- Read-only roles see disabled controls (as today). Every change is one undoable step.
- Tests: selecting a theme / spacing sends one `UPDATE_MAP`; picking a palette colour sends `UPDATE_TOPIC` with that
  colour; resetting the line colour sends `lineColor: null`.
- Commit `feat(web): mind map Format panel style options`.

### Task 7: Verification and docs

- [x] Done (commit 8d080bb + docs).

- Full checks: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build`, `pnpm test:integration`.
- Run the app (stack E2E project `-p mm-styles-e2e` on its own port, never the user's running stack) and check the new
  options by hand / with an E2E smoke test in `apps/web/e2e/` (switch theme, spacing and a topic shape).
- Docs: ADR-020 addendum "MM2b – styles", `docs/IMPLEMENTATION_PLAN.md` (MM2b entry, ticked), `docs/PROGRESS.md`
  (what changed, verified, deviations), `docs/API.md` if it lists the settings fields.
