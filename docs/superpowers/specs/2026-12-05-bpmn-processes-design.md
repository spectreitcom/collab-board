# Business processes (BPMN-style) — design

Status: approved (the user asked to start 8b.4 and 8b.5 without further questions; the calls below are the agent's)
· Date: 2026-12-05 · Size: project (Phase 8b.5)

## Intent

After flowcharts, ER and UML, the user wants to draw business processes on the board: who does what (swimlanes), what
starts and ends a process (events) and where it branches or runs in parallel (gateways). As before, diagrams are
**drawings only** — no BPMN execution, validation or XML import/export.

## Goals

- A toolbar **BPMN** menu (modelled on the UML menu) with:
  - **Task** — a rounded rectangle (radius 10, white fill, dark stroke, 140 × 80) whose text editor opens at once.
  - **Start event** — a circle with a thin border (36 × 36, stroke 2, white fill).
  - **Intermediate event** — a new shape `INTERMEDIATE_EVENT`: a double ring (36 × 36).
  - **End event** — a circle with a thick border (36 × 36, stroke 5, white fill).
  - **Exclusive / Parallel / Inclusive gateway** — new shapes `GATEWAY_EXCLUSIVE` (diamond with ×),
    `GATEWAY_PARALLEL` (diamond with +), `GATEWAY_INCLUSIVE` (diamond with ○), 50 × 50, white fill.
  - **Pool** — a frame with lanes: a click places an 800 × 400 pool with two lanes, a drag sets its size.
- **Pools and lanes**: a pool is a `FRAME` whose properties carry an optional `lanes` list (`{ id, name, size }`,
  1–50 lanes). It keeps everything a frame does: the title above it, membership (elements drawn inside become its
  members and move with it), moving, deleting with members.
  - Drawn as horizontal lanes stacked top to bottom with a 32-wide header band on the left; each lane's name is
    written vertically in its band; lines separate the lanes.
  - `size` is a relative weight: lane heights are `pool height × size / Σ sizes`, so resizing the pool scales its
    lanes.
  - Panel: lane list (name, height in units, move up / down, delete, add). Changing a lane's height changes the
    pool's height by the difference (the other lanes keep their heights); adding a lane grows the pool by the new
    lane's height (the average lane height), deleting one shrinks it — the last lane cannot be deleted.
  - Double-click a lane's header band → in-place name editor (Enter / Escape / blur commit).
- Sequence flows are ordinary connectors (labels and arrowheads since 8b.1); a message flow is a dashed connector
  (existing style controls).

## Non-goals

- BPMN semantics or validation, XML import/export, event markers (timer, message, …), task markers, event-based or
  complex gateways, vertical pools, dragging lane dividers on the canvas, lanes as separate elements (an element
  belongs to the pool, the lane is where it is drawn), nested lanes, data objects, boundary events.

## Anti-goals

- Breaking frames: a frame without `lanes` behaves and looks exactly as before.
- A pool losing its members when lanes change (membership is by the pool's box, which lane edits never move).

## Constraints

- Element `type` is `VarChar(32)` (no migration); every type list gets the three gateway types and
  `INTERMEDIATE_EVENT`.
- Property patches merge shallowly: concurrent edits of one pool's lanes conflict as one property (accepted, as for
  entity columns).
- The API hierarchy rules (frames are top level, groups may sit in frames, …) apply to pools unchanged.

## Approaches

- **A. Pool = frame with optional lanes; events / gateways = shape presets plus four small new shapes** (picked): the
  frame already solves membership, moving, cascading delete, ordering and export; the lanes are a property, so one
  undo step and one sync patch per change.
- **B. New `POOL` element type with frame-like membership**: cleaner name, but every frame branch (≈ 40 places in web
  and API: membership, hierarchy rules, export, select tool) would need a second case.
- **C. Lanes as separate elements inside a frame**: lanes could hold members themselves, but resizing one lane would
  have to move all following lanes and their members — a much larger change.
- Gateways as diamonds with text (×, +, ○) were rejected: the marker would be editable text and look wrong at most
  sizes.

## Design

### Contracts and API

- `FramePropertiesSchema.lanes`: optional array (1–50) of `{ id: 1–32 chars, name: ≤ 128, size: > 0 … 1,000,000 }`,
  unique ids. Constants `POOL_MAX_LANES`, `LANE_NAME_MAX_LENGTH`.
- `ShapeElementTypeSchema` gains `INTERMEDIATE_EVENT`, `GATEWAY_EXCLUSIVE`, `GATEWAY_PARALLEL`,
  `GATEWAY_INCLUSIVE` (shape properties; minimum 4 × 4); API `ELEMENT_TYPES`.

### Geometry (canvas engine, `pool.ts`)

- `POOL_HEADER_WIDTH = 32`. `laneBands(height, lanes)` → `{ id, top, height }[]` (proportional to `size`, the last
  band ends exactly at the bottom). `laneAt(bands, y)`.

### Web

- `FrameBody` draws the lanes when present (header band fill = the frame background darkened slightly, lane names
  rotated −90°, separators).
- Shapes: `INTERMEDIATE_EVENT` = ring + inner ring at 80 %; gateways = diamond + marker (× / + strokes, ○ circle)
  in the stroke colour. Hit shapes: ellipse / diamond. Not next-step sources.
- `pool-commands.ts`: rename lane, set lane height, add / delete / move lane — one undo step each.
- `LaneNameEditor` (`EDITING_LANE { elementId, laneId }`), opened by a double-click on a lane band of a pool.
- Tools: `bpmn-task`, `bpmn-start`, `bpmn-intermediate`, `bpmn-end`, `bpmn-exclusive`, `bpmn-parallel`,
  `bpmn-inclusive` (create-tool presets) and `bpmn-pool` (the frame tool with lanes).

## Testing

- Contracts: lanes limits and unique ids; new shape types accepted.
- Engine: band layout (proportional, last band to the bottom), `laneAt`.
- API: integration round trip of a pool with lanes and a gateway.
- Web: pool commands (height changes the pool, add / delete / move, last lane kept) as single undo steps; the pool tool
  creates a frame with two lanes and captures elements under it; presets create the right type, size and properties;
  BPMN menu lists the items; lane name editor.
- Playwright full stack: place a pool, a start event, a task, a gateway and an end event inside it, connect start →
  task, rename a lane, reload and assert lanes, members and types persisted.

## Left to the builder

- Exact marker proportions, header band shade, icons.
