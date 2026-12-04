# ER entities with column-level relations — design

Status: approved · Date: 2026-12-04 · Size: project (part 3 of the diagramming tools roadmap, Phase 8b.3)

## Intent

The user plans database schemas on the board. Part 1 (8b.1) gave connectors crow's-foot arrowheads and end labels;
part 2 (8b.2) added flowchart symbols. What is missing is the entity itself: a table with a name and columns (name,
type, PK/FK), and relations that visibly run from a foreign-key column to the referenced column — the way
dbdiagram.io or DrawSQL draw them.

Diagrams stay **drawings only** (decided in 8b.1): no SQL/Prisma generation or import, no validation; column types
are free text.

## Goals

- **Entity element:** a header with the table name and one row per column. Each row shows a key marker (PK / FK /
  both / none), the column name and its type in a second, aligned column. PK columns are bold.
- **Relations attach to columns** (decided by the user): a connector end can be attached to a specific column row;
  the line leaves the left or right edge of that row, whichever is closer to the other end. Reordering columns keeps
  the attachment (by column id); deleting the column falls back to the entity's side.
- **Self-referencing relations** (decided by the user): a relation may connect two different columns of the same
  entity (e.g. `employees.manager_id → employees.id`). The connector rule "source and target must differ" becomes
  "must differ, unless both ends are on the same entity with different `columnId`s" — in contracts
  (`ConnectorPropertiesSchema` refine), the API domain rule and the editor (`addConnector`, connector tool target
  exclusion). Such a connector is drawn as a loop: both ends leave the entity's **right** side (agent's call), go
  out by `ORTHOGONAL_MARGIN` (24) and join with a vertical segment, regardless of the connector's routing setting
  (straight or curved self-loops would cut through the table).
- **Editing on the board:**
  - Double-click the header or a cell (name / type) to edit it in place.
  - Tab moves name → type → next row's name; Shift+Tab backwards.
  - Enter on the last row adds a new column and focuses its name; Enter elsewhere commits and moves to the next
    row's name.
  - Backspace in an empty name (with an empty type) deletes that column and focuses the previous one.
  - Escape / clicking outside commits.
- **Properties panel:** list of columns with PK and FK toggles, move up / down, add, delete; header fill colour
  (shape palette); font size.
- **New entity:** created from a toolbar button "Entity" (one click places it), with name `table` selected for
  editing and one column `id` / `uuid` / PK.
- **Relation creation:** the connector tool highlights the row under the pointer on an entity; releasing on a row
  attaches to that column, releasing on the header attaches to the entity's side (existing behaviour). Starting a
  connector on a row attaches its source to that column.
- **Default ER heads:** when a newly drawn connector has both ends on entity columns, it gets `er-many` on the end
  whose column is FK (or the source end if neither / both are FK) and `er-only-one` on the other end; heads stay
  editable in the panel (agent's call).

## Non-goals

- Constraints beyond PK/FK (NOT NULL, UNIQUE, defaults, indexes), a type picker, comments per column.
- Automatically marking a column as FK when a relation is drawn, or creating columns from relations.
- SQL / Prisma / DBML import or export; schema validation.
- "+" next-step handles for entities.
- Row-level attachment for anything other than entities.
- Self-relations from a column to itself, or between the entity side and its own column; staggering several
  self-loops on the same entity (they share one margin).

## Anti-goals

- Relations jumping to the wrong column after reordering or deleting columns.
- Breaking existing connectors: stored endpoints without `columnId` behave exactly as today.
- An entity becoming many elements (each row its own element) — it is one element with one lifecycle.

## Constraints

- Element `type` is `VarChar(32)` — no migration. Every type list must get `ENTITY` (the 8b.2 list: contracts
  `CanvasElementTypeSchema`, `EditableElementTypeSchema`, `ELEMENT_MIN_SIZE`, properties map; API
  `element-rules.ts`; web `ToolId`, `hitShapeOf`, exhaustive switches in `element-model.ts`, rendering, panel,
  tools, toolbar, export).
- Property patches merge **shallowly**, and a version conflict replaces the local element with the server's
  (`docs/WEBSOCKET_PROTOCOL.md`). The column list is one property, so two people editing different columns of the
  same entity at the same moment: one edit wins, the other is rolled back. Accepted for now (agent's call), noted
  in the docs.
- Pure geometry (row layout, row anchor points, which row is under a point) lives in `@board/canvas-engine`; the
  engine must not know contract types beyond plain numbers/ids.
- Connector anchors today are side midpoints (`canvas-engine/src/connector.ts`, `candidates()`); `auto` picks the
  closest pair. Column anchors extend this: a column end yields two candidates (left and right edge midpoints of
  the row), `auto` picks the closer one. Entities are not rotatable (rotation fixed at 0), so row geometry stays
  axis-aligned.

## Approaches

- **A. Entity as one element with a column list** (`ENTITY`, properties include `columns: [{ id, name, type, pk,
fk }]` with stable ids; connector endpoints get optional `columnId`). One lifecycle, sync, undo; relations follow
  columns by id. Cost: new contract field on connector endpoints, engine anchor extension, custom table rendering
  and editing.
- **B. Entity as a frame/group of row elements.** Connectors attach to rows without engine changes, but a table
  becomes dozens of elements; adding/removing/reordering rows needs multi-element coordination and is fragile under
  collaboration.
- Rejected early: columns as plain text with relations by line number — any reorder re-targets relations.

**Picked by the user: A** (and, before that, column-level attachment over side-only attachment).

## Design

### Contracts

- `ENTITY` added to the element type lists. `EntityProperties`:
  - `name`: string, max 128
  - `columns`: array (max 100) of `{ id: string (nanoid-like, max 32), name: string max 128, type: string max 128,
pk: boolean, fk: boolean }`, ids unique within the entity
  - `headerColor`: `ColorSchema` (default `#bfdbfe`), `fillColor` (rows, default `#ffffff`), `strokeColor`
    (default `#1e293b`), `textColor` (default `#111827`), `fontSize` (default 14)
- `ConnectorEndpointSchema` gains optional `columnId: string | undefined` (max 32). Only meaningful when
  `elementId` points to an `ENTITY`; ignored otherwise.
- API `element-rules.ts`: accept `ENTITY`; validate column count, lengths and unique column ids (domain rule).

### Geometry (canvas engine)

- Layout constants (agent's call): header height = `fontSize × 2.2`, row height = `fontSize × 2`, horizontal padding
  10, marker column width = `fontSize × 1.6`; name/type split at the widest measured name + gap, with the type
  column left-aligned (measuring is a web concern; the engine takes the split x as input).
- Entity height is derived: `header + rows × rowHeight` (at least one row's height when there are no columns). The
  stored `height` is kept in sync by every command that changes columns or font size; resize only changes width
  (min width 120).
- `entityRowRect(box, layout, index)`, `entityRowAt(box, layout, point) → index | 'header' | null`,
  `columnAnchorCandidates(box, layout, index)` → left/right edge midpoints with outward directions; the connector
  resolution uses them when an end has a resolved row index.

### Decisions settled after the builder check (agent's calls)

- **Height:** stored and derived. Every command that changes columns or font size writes `height = header + rows ×
rowHeight`. Entities are never rotated: the transformer disables rotation whenever the selection contains an
  entity; with only entities selected, only the left/right resize anchors are shown; in a mixed selection the
  entity's height is re-derived after the transform. The API stays tolerant (no height check) — the client is the
  authority; anchor y depends only on `fontSize` and the row index, never on measured text, so all clients agree.
- **Column ends:** a column end always has `anchor: 'auto'`; the side (left/right) is chosen per render. The engine
  receives plain numbers: `ConnectorEnd` gets an optional `row: { top: number; height: number }` (local offset in the
  box); the web resolves `columnId` → row in `endOf` (`model/connectors.ts`). Unknown `columnId` → no `row` → box
  sides as today.
- **Server:** does not check that `columnId` exists (stale ids are tolerated by design). A pasted connector whose end
  becomes free drops its `columnId`. Mixed client versions are not a concern (single deployment).
- **Undo granularity:** each committed cell is one undo step; Enter on the last row (add column) is its own step.
  Commits happen on cell commit, never per keystroke, so the full `columns` array per commit (≤ 100 rows) is fine.
- **Placement:** the Entity tool works like other create tools: click places a default 240-wide entity centred on
  the pointer, drag sets the width (height derived). After creation the name editor opens with `table` selected;
  Escape keeps the entity.
- **Select vs connector tool:** with the select tool a row click selects the entity and a drag moves it; only the
  connector tool starts/ends relations on rows. No per-row handles.
- **Default ER heads:** applied only when a connector is created with both ends on columns; never changed later
  (re-attaching or toggling PK/FK does not touch heads).

### Web

- Rendering: header rect + name (bold), row separators, key markers (small "PK"/"FK" text badges or icons — builder's
  choice, must be legible at 100 %), name and type text, outer stroke. Clipped text gets an ellipsis.
- In-place editor: an HTML input overlay over the cell (same approach as the existing text editor overlay, same zoom
  handling, focus without scrolling); edits commit as one property change per committed cell.
- Connector tool: while connecting, when the target is an entity, the row under the pointer is highlighted (selection
  layer) and the resulting endpoint gets `columnId`; source likewise on pointer down.
- When a column is deleted, endpoints pointing to it are not rewritten — resolution falls back to `auto` on the
  entity box (no extra operations on other elements; agent's call).
- Toolbar: own "Entity" button after the Flowchart menu (agent's call — the toolbar now scrolls when short, and one
  button doesn't warrant a menu). No single-key shortcut.
- Properties panel section for entities (described in Goals).
- Copy/paste and duplicate: column ids are kept inside a copied entity; connectors copied together keep their
  `columnId`s (ids are unique per entity, not globally).

## Testing

- Contracts: entity schema limits and duplicate column ids; endpoint `columnId` optional and backward compatible.
- API: entity accepted; invalid column payloads rejected; integration round trip of an entity and a connector with
  `columnId`.
- Engine: row rects, row hit test, header hit, column anchors, `auto` picking the closer side; missing row falls
  back to box sides; self-loop route (same side, out by the margin, vertical join).
- Contracts/API: same-element connector accepted only with two different `columnId`s on an entity; rejected
  otherwise.
- Web: column commands (add, delete, move, toggle PK/FK, rename) keep `height` in sync and are single undo steps;
  default ER heads on column-to-column connectors; keyboard flow in the cell editor; connector tool attaches to the
  hovered row.
- Playwright full stack: create two entities, add a column, draw a relation from `orders.user_id` to `users.id`,
  reload, assert both endpoints keep their `columnId`; reorder a column and assert the connector still resolves to
  that row (via geometry or snapshot).

## Left to the builder

- Exact key marker visuals and hover styling, icon for the toolbar button.
- Whether the cell editor is a separate overlay component or an extension of the existing text editor overlay.
- How the name/type split is measured (canvas text measurement already exists in `utils/text-measure.ts`).
