# Flowchart symbols and quick "add next step" — design

Status: approved · Date: 2026-12-04 · Size: project (part 2 of the diagramming tools roadmap, Phase 8b.2)

## Intent

The user plans programming algorithms on the board as flowcharts. Part 1 (8b.1) gave connectors labels and notation
arrowheads, so `yes` / `no` branches already work, but the standard flowchart symbols are missing, and building a
chain of steps means drawing every shape and every connector by hand. This part adds the symbols and a mouse-driven
"+" that adds the next connected step in one click.

Diagrams stay **drawings only** (decided in 8b.1): no code generation, no execution, no validation of the flow.

## Goals

- Four new flowchart symbols, created from the toolbar like the existing shapes, with text inside:
  - **Terminator** (start / stop) — stadium (rectangle with fully rounded short sides).
  - **Input / output** — parallelogram slanted to the right.
  - **Subprocess** (predefined process) — rectangle with a second vertical line inside each short side.
  - **Loop / preparation** — elongated hexagon (pointed left and right sides).
  - The existing **diamond** is the decision symbol; the existing **rectangle** is the process step.
- **Quick add next step** (decided by the user: mouse, "+" at the shape's edge adds a connected step):
  - When exactly one shape is selected, a small "+" button appears just outside the middle of each of its four
    edges.
  - Clicking "+" creates a new element of the same type, size and style (fill, stroke, border, text styling — not
    the text itself) at a gap of 80 board units in that direction, plus a connector from the clicked edge of the
    source to the opposite edge of the new element.
  - Shape and connector form **one undo step**.
  - The new element becomes the selection and its text editor opens immediately, so the user types the step name.
  - If the target area overlaps another element, the new element moves further in the same direction (in steps of
    gap + size) until it does not overlap; the connector still joins the same edges.

## Non-goals

- Automatic layout or re-flow of an existing chart; inserting a step between two connected steps.
- Dragging from "+" to choose a position or a different symbol (possible follow-up).
- Keyboard-driven add-next-step (the user chose the mouse).
- Additional symbols (document, database, manual input, off-page connector, …) — easy to add later with the same
  pattern.
- Changing a symbol into another type in place (properties patches cannot change the element type).

## Anti-goals

- Breaking existing boards or any existing shape behaviour (resize, rotation, snapping, export, copy/paste, sync).
- "+" buttons getting in the way: they must not appear during drags, resizes, text editing, multi-selection, for
  locked elements or for users without edit rights.

## Constraints

- Element `type` is persisted as `VarChar(32)` — no migration; every place that enumerates shape types must list the
  new ones: contracts `CanvasElementTypeSchema` (`enums/canvas.ts`), `ShapeElementTypeSchema`, `ELEMENT_MIN_SIZE`,
  property schema map; API `element-rules.ts`; canvas-engine `HitShape` (so clicks in the empty corners of the
  stadium, parallelogram and hexagon do not select them); web `ToolId`, `hitShapeOf`, the exhaustive switches in
  `element-model.ts` (`isTextElementType`, `textOf`, `describeElement`, `colorPropertyOf`, `currentColor`,
  `paletteFor`, `ELEMENT_LABEL`), defaults, `element-body.tsx` rendering, text editor overlay, properties panel,
  tools, toolbar, export. Flowchart types are already foreseen in spec 10.1 as future element types — no ADR.
- Pure geometry (symbol outlines, text box insets, "+" placement and free-spot search) belongs in
  `@board/canvas-engine` (no React/Konva) with unit tests.
- Undo history: a single `canvas().add([shape, connector])` call yields one entry (verified in `canvas-store.ts` /
  `undo-history.ts`). Calling `add` directly skips `insert()`, so the new command sets parent membership and the
  selection itself.
- Connector ends attach with `anchor` `top` / `right` / `bottom` / `left` (`ConnectorEndpointSchema`).

## Approaches

Considered:

- **A. Each symbol as its own element type** (`TERMINATOR`, `PARALLELOGRAM`, `SUBPROCESS`, `PREPARATION`), sharing
  `ShapePropertiesSchema` like `DIAMOND` and `TRIANGLE`. Fits every existing rule keyed by type; no migration;
  cost: several type lists to extend, and no in-place switching between symbols.
- **B. One `FLOWCHART` type with a `symbol` property.** Fewer lists to touch and in-place switching, but breaks the
  existing pattern (diamond would stay a separate type) and moves size/render rules from type to a property.
- Rejected early: symbols as grouped templates — group text is not editable like a shape's, and "+" would have
  nothing sensible to attach to.

**Picked by the user: A.**

## Design

### Symbols

| Type            | Toolbar label  | Outline (in the element's box)                                    | Text box inset          |
| --------------- | -------------- | ----------------------------------------------------------------- | ----------------------- |
| `TERMINATOR`    | Start / end    | rounded rect, corner radius = height / 2                          | horizontal height / 4   |
| `PARALLELOGRAM` | Input / output | slant = min(20 % width, height / 2) (agent's call)                | horizontal slant        |
| `SUBPROCESS`    | Subprocess     | rectangle + inner vertical lines at 10 % width (min 8, max 24)     | horizontal line offset  |
| `PREPARATION`   | Loop           | hexagon, point depth = min(20 % width, height / 2)                | horizontal point depth  |

- Default size 160 × 120 for all four, the same as rectangle / ellipse / diamond (agent's call: a chart built from
  defaults keeps one row height); default style = the current shape defaults.
- Text padding: `TEXT_PADDING` is one number per type today, shared by the renderer and the HTML text editor. It
  becomes a per-type function of the element size returning `{ x, y }` (horizontal = base padding + the symbol's
  inset), used by both, so typed text lines up with drawn text (agent's call).
- `borderRadius` is ignored by the new types (as by ellipse/diamond).
- Connector anchors stay at the box edge midpoints, as for every shape today (`canvas-engine/connector.ts`); on the
  parallelogram and hexagon left/right ends stop slightly off the outline. Agent's call: moving anchors onto
  outlines touches all connectors and is a separate follow-up.

### Toolbar

**One "Flowchart" button with a fly-out** (decided by the user): the toolbar is a single unscrollable column of
about 720 px, and four more buttons would push Select and Undo/Redo off laptop-height screens. The button sits after
the shapes group and shows the icon of the last used symbol (default: terminator); clicking it opens a fly-out with
the four symbols (icon + name + role), and picking one activates that tool and closes the fly-out. The button is
shown active while any flowchart tool is active. The fly-out is keyboard accessible (arrow keys, Enter, Escape).
The last used symbol is remembered in the browser like other tool styles (agent's call). No new single-key shortcuts (agent's call: free letters are scarce and
ambiguous). The diamond tool's tooltip becomes "Diamond (decision)".

### Quick add next step

- Applies to the box shapes: rectangle, ellipse, diamond, triangle, the four new symbols, and sticky notes (agent's
  call: cheap and useful for process sketches). Not to text, images, links, frames, groups, connectors, freehand.
- Rendered in the selection layer, constant on-screen size (≈ 20 px), offset ≈ 16 px outside the edge, hidden when
  the zoomed shape is too small (edge < 40 px on screen) to avoid clutter.
- On rotated elements the buttons and the direction follow the box's unrotated axes in world space only if rotation
  is 0; for rotated elements "+" is not shown (agent's call — keeps geometry simple).
- The new element gets the **same parent as the source** (its group or frame, or none); the connector is created
  at the top level like any connector drawn by hand (agent's call: a step added to a grouped chart stays in it;
  the derived group box grows with it).
- Overlap for the free-spot search: only visible elements that are not containers (frames, groups), connectors or
  freehand strokes count; the source itself is excluded (agent's call: otherwise the enclosing frame or the
  source's existing connectors would push every candidate away).
- Connector: `routing` straight, end arrowhead `arrow`, start `none` (current connector defaults, agent's call),
  `source = { elementId: source.id, anchor: <edge> }`, `target = { elementId: new.id, anchor: <opposite edge> }`.
- Free-spot search: at most 20 steps; if no free spot is found, use the last candidate anyway.

### Out of the box everywhere else

Copy/paste, duplicate, export PNG, minimap, snapping, alignment and the properties panel treat the new types as
shapes; the panel shows the same controls as for the diamond.

## Testing

- Contracts: schemas accept the new types with shape properties; min sizes.
- API: element rules accept the new types (unit) and an integration test creates/updates one.
- Canvas engine: outline points / text insets per symbol; "+" target rect and free-spot search.
- Web: element model defaults; add-next-step command (shape + connector, one undo step, selection, editing mode,
  overlap shift); toolbar renders the group.
- Playwright full-stack: draw a terminator, add next step with "+", type text, reload, both shapes and the connector
  persist.

## Left to the builder

- Exact icons, hover styling of "+", hit area.
- Whether rendering uses Konva `Line` (closed) or a custom `Shape` per symbol.
- Whether to extract a shared "box shape types" list to cut down future additions.
