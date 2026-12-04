# ER entities with column-level relations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An `ENTITY` element (table name + columns with name, type, PK/FK) edited in place and in the panel, with
connectors that attach to individual columns — including self-relations drawn as a loop.

**Architecture:** One element type with a `columns` array (stable ids) and an optional `columnId` on connector
endpoints. Row layout, row anchors and the self-loop route are pure functions in `@board/canvas-engine`; the web
app resolves `columnId` → row, renders the table, and adds column commands, a cell editor and connector-tool
support. No migration (`type` is `VarChar(32)`); the API validates through the contracts' Zod schemas.

**Tech Stack:** TypeScript 6, Zod, NestJS, React + react-konva + Zustand, Vitest, Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-04-er-entities-design.md`

## Global Constraints

- Type name `ENTITY`; toolbar button label "Entity"; `ELEMENT_LABEL.ENTITY = 'Entity'`; no single-key shortcut.
- `EntityProperties`: `name` ≤ 128; `columns` ≤ 100 items `{ id ≤ 32, name ≤ 128, type ≤ 128, pk: boolean, fk:
boolean }`, ids unique per entity; `headerColor` default `#bfdbfe`; `fillColor` default `#ffffff`; `strokeColor`
  default `#1e293b`; `textColor` default `#111827`; `fontSize` default 14 (`FontSizeSchema`).
- Endpoint `columnId?: string` (≤ 32), always with `anchor: 'auto'`; server never checks that the column exists.
- Layout: header height = `fontSize × 2.2`; row height = `fontSize × 2`; padding 10; marker column = `fontSize × 1.6`;
  height = header + max(rows, 1) × row height; default width 240; min width 120; rotation always 0.
- New entity: name `table` (editor open with text selected), one column `id` / `uuid` / pk true / fk false.
- Self-relation: allowed only when both ends are on the same `ENTITY` with two different `columnId`s; drawn as a
  loop leaving the **right** side, out by `ORTHOGONAL_MARGIN` (24), vertical join — whatever the routing setting.
- Default heads, only at creation with both ends on columns: `er-many` on the FK end (source end if neither or both
  are FK), `er-only-one` on the other.
- Undo: each committed cell = one step; add column (Enter on last row) = its own step; every column/font command
  rewrites `height` in the same change.
- Shared packages ESM (`.js` imports); no `any`; no new dependencies. Plan/progress notes in Polish; code/docs here
  in English.

## Review Focus

- Reordering columns after drawing a relation: the line must stay on the same column (by id) — test in Task 3
  (`endOf` resolves by id) and Task 9 (e2e reorder).
- Deleting a column that a relation points to: the end falls back to the entity's sides, no crash — test in Task 3.
- An entity with zero columns: height = header + one row; row hit test returns `null` below the header — test in
  Task 2.
- Copy/paste a connector without its entity: the free end drops `columnId` — test in Task 4.
- Self-relation between two columns, then one of them deleted: renders as a normal connector to the side (no loop
  with a missing row) — test in Task 3.

---

### Task 1: Contracts and API

**Files:**

- Modify: `packages/contracts/src/enums/canvas.ts`, `packages/contracts/src/canvas/elements.ts`
  (`EditableElementTypeSchema`, `ELEMENT_MIN_SIZE`, new `EntityColumnSchema` / `EntityPropertiesSchema`,
  `ConnectorEndpointSchema.columnId`, the connector `.refine` at ~line 252, `CanvasElementSchema` union,
  `ELEMENT_PROPERTIES_SCHEMAS`)
- Modify: `apps/api/src/modules/canvas/domain/element-rules.ts` (`ELEMENT_TYPES`)
- Modify (temporary fall-through so the web compiles): exhaustive switches/Records in
  `apps/web/src/features/canvas/model/element-model.ts` and `components/elements/element-body.tsx` (render nothing
  special yet — a plain `Rect`; Task 3 replaces it)
- Test: `packages/contracts/src/canvas/elements.test.ts`, `apps/api/test/canvas.int-spec.ts`

**Interfaces:**

- Produces: `ENTITY` in `EditableElementType`; types `EntityColumn`, `EntityProperties`, `EntityElement`;
  `ConnectorEndpoint.columnId?: string`; constants `ENTITY_MAX_COLUMNS = 100`, `ENTITY_TEXT_MAX_LENGTH = 128`,
  `ENTITY_COLUMN_ID_MAX_LENGTH = 32`; `ELEMENT_MIN_SIZE.ENTITY = { width: 120, height: 4 }`.

- [x] **Step 1: Failing tests** (contracts):
  - a full `ENTITY` element with two columns parses; 101 columns rejected; duplicate column ids rejected; name of
    129 chars rejected.
  - endpoint with `columnId: 'c1'` parses; without it parses (old data); `columnId` of 33 chars rejected.
  - connector with `source.elementId === target.elementId === 'e1'` and `columnId`s `'a'`/`'b'` parses; same ids
    without `columnId` rejected; same element with equal `columnId`s rejected; one side with `columnId` only
    rejected.
  - Integration: create an `ENTITY` and a self-relation connector (`columnId` `a` → `b`) via the operations
    endpoint, read the board — both round-trip with `columnId`s.
- [x] **Step 2: Run** `pnpm --filter @board/contracts test` — FAIL.
- [x] **Step 3: Implement.** The refine becomes: free source, or different elements, or same element with both
      `columnId`s set and different (the "same element must be an ENTITY" part is enforced by the editor; the
      contract cannot see the other element).
- [x] **Step 4: Run** contracts, API unit, `pnpm typecheck`, `pnpm test:integration` — PASS.
- [x] **Step 5: Commit** `feat(contracts,api): entity element and column endpoints`

### Task 2: Engine — entity layout, row anchors, self-loop route

**Files:**

- Create: `packages/canvas-engine/src/entity.ts`, `packages/canvas-engine/src/entity.test.ts`
- Modify: `packages/canvas-engine/src/connector.ts` (+ `connector.test.ts`), `packages/canvas-engine/src/index.ts`

**Interfaces:**

- Produces:
  - `interface EntityLayout { headerHeight: number; rowHeight: number; padding: number; markerWidth: number }`
  - `entityLayout(fontSize: number): EntityLayout`
  - `entityHeight(fontSize: number, rowCount: number): number`
  - `entityRowRect(box: Rect, fontSize: number, index: number): Rect` (world)
  - `entityRowAt(box: Rect, fontSize: number, rowCount: number, point: Point): number | 'header' | null`
  - `ConnectorEnd.row?: { top: number; height: number }` — offset from the box top (local); when set, candidates are
    the left/right edge points at `top + height / 2` with directions `(-1,0)` / `(1,0)`.
  - `isSelfLoop(source: ConnectorEnd, target: ConnectorEnd): boolean` — both have `row` and equal boxes (x, y,
    width, height).
  - `selfLoopRoute(resolved: ResolvedConnector): ConnectorRoute` — `[s, s+24x, e+24x, e]` on the right side.
  - `resolveConnector` forces both ends to the right side when `isSelfLoop`.

- [x] **Step 1: Failing tests:**
  - `entityLayout(14)` → `{ headerHeight: 30.8, rowHeight: 28, padding: 10, markerWidth: 22.4 }` (`toBeCloseTo`).
  - `entityHeight(14, 3)` ≈ 114.8; `entityHeight(14, 0)` ≈ 58.8.
  - box `{x:100,y:50,width:240,height:114.8}`, fontSize 14: `entityRowRect(box,14,1)` ≈ `{x:100,y:108.8,width:240,
height:28}`; `entityRowAt(...,{x:150,y:60})` → `'header'`; `{x:150,y:110}` → 1; `{x:150,y:200}` → null; with
    `rowCount` 0 a point at y 90 → null.
  - `resolveConnector` with source `{ box: A, anchor:'auto', row:{top:30.8,height:28} }` and a target box to the
    right → start = `(A.x + A.width, A.y + 44.8)`; target to the left → start on the left edge.
  - same box, rows `{top:30.8}` and `{top:86.8}` → `isSelfLoop` true; both ends on the right edge;
    `selfLoopRoute` points `[340,94.8, 364,94.8, 364,150.8, 340,150.8]` for box x 100, width 240, y 50.
  - ends without `row` resolve exactly as before (existing tests untouched).
- [x] **Step 2: Run** `pnpm --filter @board/canvas-engine test` — FAIL.
- [x] **Step 3: Implement** in `entity.ts` / `connector.ts` (rotation is 0 for entities; `row` candidates may ignore
      rotation — document it in a comment).
- [x] **Step 4: Run** — PASS.
- [x] **Step 5: Commit** `feat(canvas-engine): entity rows, column anchors, self-loop route`

### Task 3: Web model, rendering, connector resolution, transformer

**Files:**

- Modify: `apps/web/src/features/canvas/model/element-model.ts` (`createElement` for `ENTITY` with defaults from
  Global Constraints, `DEFAULT_SIZE.ENTITY` = 240 × `entityHeight(14,1)`, `ELEMENT_LABEL`, `hitShapeOf` → `'rect'`,
  `textOf` → name, `describeElement`, colour helpers, `normalizeBox` keeps entity height derived and rotation 0)
- Create: `apps/web/src/features/canvas/components/elements/entity-body.tsx` (+ export the name/type split helper
  from `apps/web/src/features/canvas/model/entity-layout.ts`)
- Modify: `components/elements/element-body.tsx` (render `EntityBody`), `model/connectors.ts` (`endOf` resolves
  `columnId`; `connectorGeometry` uses `selfLoopRoute` when `isSelfLoop`),
  `components/layers/selection-layer.tsx` (no rotation when the selection has an entity; only `middle-left` /
  `middle-right` anchors when only entities are selected; entity height re-derived after transform)
- Test: `model/element-model.test.ts`, `model/connectors.test.ts` (create if missing), `model/entity-layout.test.ts`

**Interfaces:**

- Consumes: Task 2 functions; Task 1 types.
- Produces: `entityTypeColumnX(element: EntityElement, measure?: (text: string, fontSize: number) => number):
number` (x offset of the type column, local); `entityCellAt(element, point): { row: number; cell: 'name' | 'type' }
| 'header' | null`; `withEntityHeight(element: EntityElement): EntityElement`.

- [x] **Step 1: Failing tests:**
  - `createElement('ENTITY', …)` → name `table`, one column `{ name:'id', type:'uuid', pk:true, fk:false }` with a
    non-empty id, height ≈ 58.8, width 240.
  - `withEntityHeight` with 3 columns at fontSize 14 → height ≈ 114.8.
  - `connectorGeometry` for a connector with `target.columnId` of the second column → end y = entity.y + 30.8 + 28 +
    14; after swapping the columns' order → end y moves to the first row; with an unknown `columnId` → end on a box
    side (as without `columnId`).
  - self-relation with two existing columns → route has 4 points on the right side; one column deleted → ordinary
    2-point straight route.
  - `entityCellAt`: point in the header → `'header'`; left of the split in row 0 → `{row:0, cell:'name'}`; right of
    it → `{row:0, cell:'type'}`.
- [x] **Step 2: Run** `pnpm --filter @board/web test` — FAIL.
- [x] **Step 3: Implement** model, `EntityBody` (header rect with `headerColor` + bold name; rows on `fillColor`
      with separators; "PK"/"FK" markers in the marker column; name; type at `entityTypeColumnX`; PK rows bold;
      ellipsis on overflow), `endOf`, geometry, transformer rules.
- [x] **Step 4: Run** web tests + `pnpm typecheck` — PASS.
- [x] **Step 5: Commit** `feat(web): render entities and resolve column endpoints`

### Task 4: Entity commands

**Files:**

- Create: `apps/web/src/features/canvas/model/entity-commands.ts`, `entity-commands.test.ts`
- Modify: `apps/web/src/features/canvas/model/editor-commands.ts` (`cloneElements`: a connector end that becomes free
  drops `columnId`)

**Interfaces:**

- Consumes: `updateElements`, `withEntityHeight`.
- Produces (each returns void, one `updateElements` call = one undo step, height kept in sync):
  `renameEntity(id, name)`, `updateEntityColumn(id, columnId, patch: Partial<Pick<EntityColumn, 'name' | 'type' |
'pk' | 'fk'>>)`, `addEntityColumn(id, afterColumnId: string | null): string` (returns the new column id; new
  column `{ name:'', type:'', pk:false, fk:false }`), `deleteEntityColumn(id, columnId)`, `moveEntityColumn(id,
columnId, direction: -1 | 1)`, `setEntityFontSize(id, size)`.

- [x] **Step 1: Failing tests:** each command changes exactly what it says, writes the derived height, and one
      `undo()` reverts it; `addEntityColumn(id, null)` appends; at 100 columns `addEntityColumn` is a no-op returning
      `''`; `moveEntityColumn` at the edge is a no-op; read-only session → no change; pasting a connector without its
      entity → pasted endpoint has no `columnId`.
- [x] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [x] **Step 5: Commit** `feat(web): entity column commands`

### Task 5: In-place cell editor and keyboard flow

**Files:**

- Modify: `apps/web/src/features/canvas/stores/tool-store.ts` (interaction `{ mode: 'EDITING_ENTITY'; elementId:
string; target: 'name' | { columnId: string; cell: 'name' | 'type' } }`)
- Create: `apps/web/src/features/canvas/components/editor/entity-cell-editor.tsx`,
  `apps/web/src/features/canvas/model/entity-keyboard.ts` (+ `.test.ts`)
- Modify: `components/editor/board-editor.tsx` (mount the editor), `tools/select-tool.ts` (double-click on an entity
  → `entityCellAt` → `EDITING_ENTITY`), `components/layers/next-step-handles.tsx` only if needed to hide handles
  (entities are not next-step sources already)

**Interfaces:**

- Consumes: Task 4 commands; `entityCellAt`.
- Produces: `nextEntityTarget(element: EntityElement, target, key: 'Tab' | 'ShiftTab' | 'Enter'):
{ target; addAfter?: string } | null` (pure; `addAfter` = column id after which a new column must be added) and
  `shouldDeleteOnBackspace(column: EntityColumn): boolean`.

- [x] **Step 1: Failing tests** (`entity-keyboard.test.ts`): Tab name→type→next row name; Tab from the last type →
      null (commit, close); Shift+Tab reverses (header from first name); Enter on last row → `addAfter` = last column
      id; Enter elsewhere → next row name; Backspace deletes only when name and type are empty.
- [x] **Step 2: Run** — FAIL. **Step 3: Implement** the pure keyboard logic, then the overlay: an `<input>`
      positioned over the cell (zoom-aware, same pattern as `text-editor-overlay.tsx`, `focus({ preventScroll:
true })`), commit on Tab/Enter/blur/Escape through Task 4 commands (one step per committed cell), Enter on the
      last row → `addEntityColumn` then focus the new name.
- [x] **Step 4: Run** web tests — PASS. **Step 5: Commit** `feat(web): edit entity cells in place`

### Task 6: Properties panel

**Files:**

- Create: `apps/web/src/features/canvas/components/properties-panel/entity-columns.tsx` (+ `.test.tsx`)
- Modify: `components/properties-panel/properties-panel.tsx` (entity section: header colour from `SHAPE_FILLS`, font
  size from `FONT_SIZES`, columns list)

- [x] **Step 1: Failing tests:** rows show name/type with PK and FK checkboxes (accessible names "Primary key" /
      "Foreign key" + column name); toggling calls `updateEntityColumn`; "Move up"/"Move down" disabled at the edges;
      "Add column" appends; "Delete column" removes; read-only → controls disabled.
- [x] **Step 2–4:** run FAIL → implement → PASS. **Step 5: Commit** `feat(web): entity panel`

### Task 7: Connector tool — column attachment, self-relations, default heads

**Files:**

- Modify: `apps/web/src/features/canvas/tools/connector-tool.ts`, `model/editor-commands.ts` (`addConnector`
  accepts the same entity with different `columnId`s; `attachableElementAt` no longer excludes the source entity),
  `stores/tool-store.ts` (`CONNECTING_ELEMENTS` gains `targetColumnId: string | null`),
  `components/layers/selection-layer.tsx` (highlight the hovered row while connecting)
- Test: `tools/connector-tool.test.ts` (create if missing), `model/editor-commands.test.ts`

**Interfaces:**

- Produces: `columnAt(elementId: string, point: Point): string | null` (in `entity-layout.ts`, header/outside → null);
  `defaultErHeads(source: ConnectorEndpoint, target: ConnectorEndpoint, elements): { startArrowhead; endArrowhead }
| null`.

- [x] **Step 1: Failing tests:**
  - pointer down on row 1 of entity A, up on row 0 of entity B → connector `source = { elementId:A, columnId:A.c1 }`,
    `target = { elementId:B, columnId:B.c0 }`, both `anchor:'auto'`.
  - up on B's header → target has no `columnId`.
  - down on A row 1, up on A row 0 → self-relation created; down and up on the same row → nothing created; down on
    a rectangle and up on the same rectangle → nothing (unchanged).
  - heads: source column fk → start `er-many`, end `er-only-one`; target column fk only → start `er-only-one`, end
    `er-many`; neither fk → start `er-many`; one end not on a column → default heads unchanged.
- [x] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat(web): connect entity columns`

### Task 8: Entity tool and toolbar button

**Files:**

- Modify: `stores/tool-store.ts` (`ToolId` + `'entity'`), `tools/index.ts` (`createTool('entity', 'ENTITY')`),
  `tools/create-tool.ts` (for `ENTITY`: drag sets width only; after creation open `EDITING_ENTITY` on `'name'`),
  `components/toolbar/tool-bar.tsx` (button "Entity" after the Flowchart menu, lucide `Table` icon)
- Test: `tools/create-tool.test.ts` (create if missing), `components/toolbar/` test next to existing ones

- [x] **Step 1: Failing tests:** click places a 240-wide entity centred on the pointer with derived height and opens
      the name editor; a drag 300 px wide → width 300, height derived; the "Entity" button sets the tool and has
      `aria-pressed` while active; read-only → no button.
- [x] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat(web): entity tool`

### Task 9: End-to-end, full checks, docs

**Files:**

- Modify: `apps/web/e2e/stack/advanced-editor.spec.ts`, `docs/IMPLEMENTATION_PLAN.md` (8b.3 ticked with spec and
  plan names; "Następny krok"), `docs/PROGRESS.md` (new "Faza 8b.3" section in Polish, same shape as 8b.2; record
  the accepted conflict behaviour of concurrent column edits)

- [x] **Step 1: Playwright** "entities: column relation survives reload and reorder": create entities `users` and
      `orders` (Entity button, type names), add column `user_id` to `orders` (Enter on last row), draw a connector
      from `orders.user_id` to `users.id` with the connector tool, reload (wait for `html[data-hydrated="true"]`),
      assert via `GET /api/v1/boards/:id/canvas` both endpoints keep their `columnId`; move `user_id` up in the panel
      and assert the connector's endpoint still references the same `columnId`.
- [x] **Step 2: Run** `pnpm --filter @board/web test:e2e:stack` (stack running; shared packages changed → rebuild with
      `up -d --build --renew-anon-volumes`, never `down -v`) — PASS, record counts.
- [x] **Step 3: Full CI set** + `pnpm test:integration` — PASS, record counts.
- [ ] **Step 4: Manual check** (controller, browser): entity look at 100 %, editing flow, relation to a row,
      self-loop, reorder/delete column, PNG export.
- [x] **Step 5: Docs** and commit `docs: 8b.3 ER entities done`
