# Diagram connectors (labels + notation arrowheads) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Connectors get start/middle/end text labels and per-end arrowheads from flowchart, UML and ER (crow's
foot) notations.

**Architecture:** Contracts gain three optional flat label fields and a wider `ArrowheadSchema`. Pure geometry (route
flattening, point-at-distance, label placement, nearest slot, arrowhead primitives) lives in `@board/canvas-engine`.
The web `ConnectorNode` becomes one Konva `Shape` whose scene function draws route + heads + labels from its
`points`/`bezier` attributes, so the existing imperative drag update (`element-drag.ts`) and PNG export keep working.
Editing via the properties panel and a double-click inline input.

**Tech Stack:** TypeScript 6, Zod 4, Vitest, React + react-konva, Playwright, NestJS (API validates through
`ELEMENT_PROPERTIES_SCHEMAS`).

**Spec:** `docs/superpowers/specs/2026-12-02-diagram-connectors-design.md`

## Global Constraints

- Strict TS, no `any`; shared packages are ESM — relative imports end in `.js`.
- `@board/canvas-engine` must not import React, Konva, NestJS, Prisma or `@board/contracts`.
- UI copy in English. Plan/progress notes (`IMPLEMENTATION_PLAN.md`, `PROGRESS.md`) in Polish.
- Existing stored connectors (no label fields, heads `none`/`arrow`) must validate and render exactly as before.
- No new dependencies.
- CI gate before finishing: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build`.

## Review Focus

1. Old connector without label fields loaded from the API → validates, renders, panel shows empty inputs (Task 1, 4).
2. Very short connector (shorter than the two heads) → no NaN, no reversed line; heads still drawn (Task 2).
3. Zero-length segments / coincident ends (free ends at the same point) → direction falls back to `{x:1,y:0}`,
   no NaN (Task 2).
4. Two users editing different label slots concurrently → neither overwrites the other (flat fields; Task 1 test
   asserts a partial patch keeps the other slots).
5. Dragging an attached element → labels and heads follow live, not only on drop (Task 3, e2e in Task 5).

---

### Task 1: Contracts — label fields and arrowhead kinds

**Files:**

- Modify: `packages/contracts/src/canvas/elements.ts` (constants block; `ArrowheadSchema`; `ConnectorPropertiesSchema`)
- Test: `packages/contracts/src/canvas/elements.test.ts`
- Modify: `apps/web/src/features/canvas/model/element-model.ts:311-325` (new connector defaults)
- Test: `apps/api/src/modules/canvas/infrastructure/zod-element-type-rules.spec.ts` (create if missing, Jest)

**Interfaces:**

- Produces: `CONNECTOR_LABEL_MAX_LENGTH = 200`; `ArrowheadSchema = z.enum(['none','arrow','open-arrow','circle',
'triangle','diamond','diamond-filled','er-one','er-only-one','er-zero-or-one','er-many','er-one-or-many',
'er-zero-or-many'])`; `ConnectorProperties.startLabel?: string`, `middleLabel?: string`, `endLabel?: string`;
  `export const CONNECTOR_LABEL_SLOTS = ['start','middle','end'] as const; export type ConnectorLabelSlot`;
  `export function connectorLabel(p: ConnectorProperties, slot: ConnectorLabelSlot): string` (missing → `''`);
  `export const CONNECTOR_LABEL_FIELD: Record<ConnectorLabelSlot, 'startLabel'|'middleLabel'|'endLabel'>`.

- [ ] **Step 1: Failing tests** in `elements.test.ts`, new `describe('connector labels and arrowheads')` reusing the
      connector fixture from "does not let a connector connect an element to itself":
  - `accepts a connector without label fields` → `ok(connector) === true`.
  - `accepts labels up to 200 characters and rejects longer` → `'x'.repeat(200)` true, `'x'.repeat(201)` false, for
    each of `startLabel`, `middleLabel`, `endLabel`.
  - `accepts every notation arrowhead` → loop over all 13 values on both ends → true; `'crow'` → false.
  - `connectorLabel returns empty string for missing slots` → `connectorLabel(p, 'end') === ''`,
    with `middleLabel: 'yes'` → `'yes'`.
- [ ] **Step 2:** `pnpm --filter @board/contracts test` → new tests FAIL.
- [ ] **Step 3:** Implement. Labels: `z.string().max(CONNECTOR_LABEL_MAX_LENGTH).optional()`. Export new symbols
      from the canvas index. In `element-model.ts` create connectors with `startLabel: '', middleLabel: '', endLabel: ''`.
- [ ] **Step 4:** API test (Jest): through the real `ZodElementTypeRules`, an existing connector updated with patch
      `{ middleLabel: 'yes' }` then `{ endLabel: '0..*' }` ends with both values (shallow merge keeps other slots); a
      connector with `endArrowhead: 'er-zero-or-many'` validates. Follow the construction used by existing specs of
      `CanvasElement` with real rules.
- [ ] **Step 5:** `pnpm --filter @board/contracts test && pnpm --filter @board/api test` → PASS;
      `pnpm typecheck` → PASS (web compiles against the wider enum; the panel still compiles because it only compares).
- [ ] **Step 6: Commit** `feat(contracts): connector labels and notation arrowheads`

### Task 2: Canvas engine — route path helpers and arrowhead geometry

**Files:**

- Create: `packages/canvas-engine/src/connector-path.ts`, `connector-path.test.ts`
- Create: `packages/canvas-engine/src/arrowheads.ts`, `arrowheads.test.ts`
- Modify: `packages/canvas-engine/src/index.ts` (export all below)

**Interfaces:**

- Consumes: `ConnectorRoute` (`connector.ts`), `Point`.
- Produces (`connector-path.ts`):
  - `type LabelSlot = 'start' | 'middle' | 'end'`
  - `flattenRoute(route: ConnectorRoute, bezierSegments?: number /* 24 */): Point[]` — polyline as-is; cubic
    bezier sampled at `bezierSegments + 1` points incl. both ends.
  - `polylineLength(points: readonly Point[]): number`
  - `pointAtDistance(points: readonly Point[], distance: number): { point: Point; direction: Point }` — distance
    clamped to `[0, length]`; `direction` = unit vector of the containing segment; skips zero-length segments;
    all-degenerate → `{ x: 1, y: 0 }`.
  - `outwardDirection(points: readonly Point[], end: 'start' | 'end'): Point` — unit vector pointing out of the line
    at that end (start: from 2nd distinct point towards 1st); degenerate → `{1,0}` for end, `{-1,0}` for start.
  - `trimPolyline(points: readonly Point[], startInset: number, endInset: number): Point[]` — removes length from
    each end; if `startInset + endInset >= length` returns `[m, m]` where `m` is the point at
    `length * startInset / (startInset + endInset)` (or the midpoint when both are 0).
  - `LABEL_END_DISTANCE = 22`, `LABEL_SIDE_OFFSET = 12`
  - `labelPosition(points: readonly Point[], slot: LabelSlot): Point` — middle: point at `length/2`, no offset;
    start/end: point at `min(LABEL_END_DISTANCE, length/2)` from that end, offset `LABEL_SIDE_OFFSET` along the left
    normal `(dir.y, -dir.x)` of the start→end direction there (above a left-to-right horizontal line).
  - `nearestLabelSlot(points: readonly Point[], point: Point): LabelSlot` — project `point` onto the polyline
    (closest point, distance along); `< length/3` → start, `> 2·length/3` → end, else middle.
- Produces (`arrowheads.ts`):
  - `type ArrowheadKind` = the 13 strings of Task 1 (duplicated literal union; web asserts assignability in Task 3).
  - `type HeadFill = 'stroke' | 'background' | 'none'`
  - `type HeadPrimitive = { kind: 'path'; points: Point[]; closed: boolean; fill: HeadFill } | { kind: 'circle';
center: Point; radius: number; fill: HeadFill }`
  - `interface ArrowheadGeometry { primitives: HeadPrimitive[]; inset: number }`
  - `arrowheadSize(strokeWidth: number): number` = `6 + strokeWidth * 2` (today's size).
  - `arrowheadGeometry(kind: ArrowheadKind, tip: Point, direction: Point, strokeWidth: number): ArrowheadGeometry`
    — `direction` is the outward unit vector; let `s = arrowheadSize`, `back(d)` = `tip − direction·d`,
    `side(p, w)` = `p ± normal·w`. Shapes (all strokes are drawn with the connector stroke):

    | kind            | primitives                                                                                  | inset |
    | --------------- | ------------------------------------------------------------------------------------------- | ----- |
    | none            | —                                                                                           | 0     |
    | arrow           | closed triangle `tip, side(back(s), s/2)` ×2, fill `stroke`                                 | s     |
    | open-arrow      | open path `side(back(s), s/2)+, tip, side(back(s), s/2)−`, fill `none`                      | 0     |
    | triangle        | as arrow, fill `background`                                                                 | s     |
    | diamond         | closed `tip, side(back(0.8s), s/2)+, back(1.6s), side(back(0.8s), s/2)−`, fill `background` | 1.6s  |
    | diamond-filled  | as diamond, fill `stroke`                                                                   | 1.6s  |
    | circle          | circle centre `back(s/2)`, r `s/2`, fill `background`                                       | s     |
    | er-one          | bar (open path) across the line at `back(0.6s)`, half-width `s/2`                           | 0     |
    | er-only-one     | bars at `back(0.6s)` and `back(s)`                                                          | 0     |
    | er-zero-or-one  | bar at `back(0.6s)`; circle centre `back(1.5s)`, r `0.35s`, fill `background`               | 0     |
    | er-many         | crow's foot: open paths `back(s)→side(tip, s/2)+`, `back(s)→tip`, `back(s)→side(tip, s/2)−` | 0     |
    | er-one-or-many  | crow's foot + bar at `back(1.4s)`                                                           | 0     |
    | er-zero-or-many | crow's foot + circle centre `back(1.6s)`, r `0.35s`, fill `background`                      | 0     |

- [ ] **Step 1: Failing tests** `connector-path.test.ts`:
  - `flattenRoute keeps polyline points` and `samples a bezier from start to end` (first/last equal the route ends,
    length = 25 for default segments).
  - `pointAtDistance clamps and interpolates` on `[(0,0),(10,0),(10,10)]`: d=5 → `(5,0)` dir `(1,0)`; d=15 →
    `(10,5)` dir `(0,1)`; d=-3 → `(0,0)`; d=99 → `(10,10)`.
  - `handles degenerate polylines` `[(3,3),(3,3)]` → point `(3,3)`, dir `(1,0)`, no NaN anywhere
    (`labelPosition`, `outwardDirection`, `trimPolyline`).
  - `trimPolyline` on `[(0,0),(100,0)]` with (10,20) → `[(10,0),(80,0)]`; with (60,60) → `[(50,0),(50,0)]`.
  - `labelPosition` on `[(0,0),(100,0)]`: middle `(50,0)`, start `(22,-12)`, end `(78,-12)`; on a 20-long line start
    is at x=10.
  - `nearestLabelSlot` on `[(0,0),(90,0)]`: `(10,5)` start, `(45,-8)` middle, `(85,0)` end.
- [ ] **Step 2: Failing tests** `arrowheads.test.ts` with `tip (100,0)`, `direction (1,0)`, `strokeWidth 2` (s=10):
  - `none has no primitives and no inset`.
  - `arrow is a filled triangle` → one closed path `[(100,0),(90,5),(90,-5)]` (order-insensitive), fill `stroke`,
    inset 10.
  - `triangle is hollow` → fill `background`; `diamond` far point `(84,0)`, inset 16; `diamond-filled` fill `stroke`.
  - `er-many draws a crow's foot` → 3 open paths starting at `(90,0)` ending at `(100,5)`, `(100,0)`, `(100,-5)`.
  - `er-zero-or-many adds a background circle` at `(84,0)` r 3.5; `er-only-one` has 2 bars at x=94 and x=90.
  - `rotates with direction` → `arrow` with direction `(0,1)`, tip `(0,100)` has base points `(±5,90)`.
- [ ] **Step 3:** `pnpm --filter @board/canvas-engine test` → FAIL.
- [ ] **Step 4:** Implement both files; export from `index.ts`.
- [ ] **Step 5:** `pnpm --filter @board/canvas-engine test && pnpm --filter @board/canvas-engine typecheck` → PASS.
- [ ] **Step 6: Commit** `feat(canvas-engine): connector path helpers and notation arrowheads`

### Task 3: Web rendering — connector as a custom Konva shape

**Files:**

- Create: `apps/web/src/features/canvas/components/elements/connector-drawing.ts`, `connector-drawing.test.ts`
- Modify: `apps/web/src/features/canvas/components/elements/connector-node.tsx`

**Interfaces:**

- Consumes: Task 2 exports; `connectorLabel` (Task 1).
- Produces:
  - `interface ConnectorDrawStyle { strokeColor: string; strokeWidth: number; dash: number[] | undefined;
startArrowhead: ArrowheadKind; endArrowhead: ArrowheadKind; labels: Record<LabelSlot, string> }`
  - `connectorScene(route: ConnectorRoute, style: ConnectorDrawStyle): { line: Point[]; heads: HeadPrimitive[];
labels: { slot: LabelSlot; text: string; at: Point }[] }` — pure: flatten, compute both heads at the ends with
    `outwardDirection`, trim the line by their insets, place non-empty labels with `labelPosition` on the
    untrimmed polyline.
  - `drawConnector(ctx: Konva.Context, scene: ReturnType<typeof connectorScene>, style: ConnectorDrawStyle): void` — line (dash, round
    caps/joins), then heads (`stroke` fill = stroke colour, `background` = `LABEL_BACKGROUND`, all stroked), then
    labels: `LABEL_FONT_SIZE = 12 + strokeWidth` px sans (same stack as `FONT_STACKS.SANS`), centred, a
    `LABEL_BACKGROUND = '#ffffff'` rounded rect padded 3 px behind each, text in stroke colour; multi-line labels
    split on `\n`.
  - `ConnectorNode` renders `<Shape id name="element" points bezier sceneFunc hitFunc …/>`; `sceneFunc` reads
    `shape.getAttr('points')`/`getAttr('bezier')` (so `element-drag.ts:143` `setAttrs({ points, bezier })` keeps
    working untouched); `hitFunc` strokes the flattened route with width `Math.max(16, strokeWidth + 10)`.
    `opacity`, `visible`, `perfectDrawEnabled={false}` kept.
- [ ] **Step 1: Failing tests** `connector-drawing.test.ts` (pure `connectorScene`):
  - `trims the line under filled heads` → straight route `(0,0)→(100,0)`, `endArrowhead: 'arrow'`, strokeWidth 2 →
    `line` last point `(90,0)`, first `(0,0)`.
  - `keeps the line full for ER heads` → `er-many` both ends → line `(0,0)…(100,0)`.
  - `places only non-empty labels` → `{ start: '1', middle: '', end: '0..*' }` → slots `start`,`end`.
  - `type-level: every contract arrowhead is an ArrowheadKind` → `const kinds: ArrowheadKind[] =
ArrowheadSchema.options;` compiles (and its length is 13).
- [ ] **Step 2:** `pnpm --filter @board/web test -- connector-drawing` → FAIL.
- [ ] **Step 3:** Implement `connector-drawing.ts` and switch `ConnectorNode`.
- [ ] **Step 4:** `pnpm --filter @board/web test && pnpm --filter @board/web typecheck` → PASS.
- [ ] **Step 5: Manual check** (dev server, `pnpm --filter @board/web dev` or the Compose stack): a connector with
      `arrow` end looks as before; drag an attached rectangle — line follows live; PNG export shows the connector.
      Record what was checked in the commit body.
- [ ] **Step 6: Commit** `feat(web): render connector labels and notation arrowheads`

### Task 4: Web editing — properties panel and inline label editor

**Files:**

- Modify: `apps/web/src/features/canvas/components/properties-panel/properties-panel.tsx` (`ConnectorSection`)
- Modify: `apps/web/src/features/canvas/stores/tool-store.ts` (interaction union)
- Modify: `apps/web/src/features/canvas/model/editor-commands.ts` (+ `editor-commands.test.ts`)
- Modify: `apps/web/src/features/canvas/components/editor/text-editor-overlay.tsx`
- Modify: `apps/web/src/features/canvas/components/elements/connector-node.tsx` (`onDblClick`)

**Interfaces:**

- Consumes: `CONNECTOR_LABEL_FIELD`, `connectorLabel`, `CONNECTOR_LABEL_MAX_LENGTH` (Task 1); `nearestLabelSlot`,
  `labelPosition`, `flattenRoute` (Task 2); `connectorGeometry` (`model/connectors.ts`).
- Produces:
  - `InteractionState` member `{ mode: 'EDITING_LABEL'; elementId: string; slot: ConnectorLabelSlot }`;
    `editingLabel(interaction): { elementId: string; slot: ConnectorLabelSlot } | null` in `tool-store.ts`, exported
    from `stores/index.ts`. (`editingElementId` stays `EDITING_TEXT`-only.)
  - `startConnectorLabelEditing(id: string, slot: ConnectorLabelSlot): void` — same guards as `startTextEditing`
    (exists, not effectively locked, `canEdit()`, type `CONNECTOR`); selects it and sets the interaction.
  - `commitConnectorLabel(id: string, slot: ConnectorLabelSlot, text: string): void` — clears the interaction if it
    matches; trims trailing whitespace, slices to the max length; patches only `CONNECTOR_LABEL_FIELD[slot]` when it
    changed (one history step).
- [ ] **Step 1: Failing tests** in `editor-commands.test.ts` (follow the file's existing store setup):
  - `commitConnectorLabel patches only the edited slot` → connector with `startLabel: '1'`; commit `'end'`,`'0..*'`
    → `startLabel` still `'1'`, `endLabel` `'0..*'`, one undo restores `endLabel: ''`.
  - `commitConnectorLabel with unchanged text adds no history entry`.
  - `startConnectorLabelEditing ignores locked connectors and viewers`.
- [ ] **Step 2:** `pnpm --filter @board/web test -- editor-commands` → FAIL.
- [ ] **Step 3:** Implement commands and interaction state.
- [ ] **Step 4:** `ConnectorNode` `onDblClick`: pointer → world (`stage.getRelativePointerPosition()` on the
      layer's transform, as other tools do) → `nearestLabelSlot(flattenRoute(route), point)` →
      `startConnectorLabelEditing`. In `text-editor-overlay.tsx` add `ConnectorLabelEditor` (single-line `<input>`,
      `aria-label="{Start|Middle|End} label"`, centred on `worldToScreen(labelPosition(...))`, width 160, Enter/Escape/
      blur commit, `stopPropagation` on keys — mirror `FrameTitleEditor`).
- [ ] **Step 5:** `ConnectorSection`: replace the two checkboxes with
  - three `<input type="text">` (labels "Start label", "Middle label", "End label", `maxLength` 200), committing on
    blur/Enter via `updateElements({ [id]: { properties: { [field]: value } } })`;
  - two `<select>` ("Start", "End") with `<optgroup>`s — General: None, Arrow, Open arrow, Circle; UML: Inheritance
    (triangle), Aggregation (diamond), Composition (diamond-filled); ER: One, Exactly one, Zero or one, Many, One or
    many, Zero or many.
- [ ] **Step 6:** `pnpm --filter @board/web test && pnpm --filter @board/web typecheck && pnpm --filter @board/web lint`
      → PASS.
- [ ] **Step 7: Commit** `feat(web): edit connector labels and arrowheads`

### Task 5: End-to-end check, docs, full gate

**Files:**

- Modify: `apps/web/e2e/stack/advanced-editor.spec.ts` (new test)
- Modify: `docs/IMPLEMENTATION_PLAN.md` (new phase), `docs/PROGRESS.md`, `docs/DOMAIN_MODEL.md` (connector
  properties, if listed there)

- [ ] **Step 1:** New Playwright test `labels connectors and uses ER arrowheads`: create two rectangles and a
      connector (reuse helpers from the routing test at line ~122), select it, fill "Middle label" `places` and
      "End label" `0..*`, choose End → "Zero or many"; reload (wait for `html[data-hydrated="true"]`); select the
      connector — inputs still show `places`/`0..*` and the select shows "Zero or many". Then double-click near the
      connector's start, type `1`, Enter → "Start label" input shows `1`.
- [ ] **Step 2:** Run with the Compose stack: `pnpm --filter @board/web test:e2e:stack -- advanced-editor` → PASS.
- [ ] **Step 3:** Docs (Polish): in `IMPLEMENTATION_PLAN.md` add after Faza 8 a new section
      „Faza 8b – Narzędzia diagramowe (na prośbę użytkownika, 2026-12-02)” with checklist items 1–5 from the spec's
      roadmap, item 1 ticked; update „Następny krok”. Add a `PROGRESS.md` entry (what changed, verification table,
      deviations: flat label fields, single Konva shape renderer).
- [ ] **Step 4:** Full gate: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build` and
      `pnpm test:integration` → all PASS (report failures verbatim otherwise).
- [ ] **Step 5: Commit** `test(web): e2e for connector labels; docs: phase 8b`
