# UML sequence diagram — design

Status: approved (the user picked the full variant — messages attached to lifelines at their own height, following
moves, with activation bars — and asked to start without further questions; the remaining calls are the agent's) ·
Date: 2026-12-05 · Size: project (Phase 8b.4, part 3 of 3)

## Intent

Let the user draw UML sequence diagrams that stay tidy while they are edited: participants (lifelines) with a dashed
line, messages that are attached to a lifeline at a specific height and follow it when the lifeline moves, and
activation bars. The user rejected the cheap variant (loose arrows) because it falls apart with every correction.
Diagrams stay drawings only.

## Goals

- **Lifeline element** (`LIFELINE`): a head (a box with the participant name, or an actor stick figure with the name
  below) and a dashed vertical line down to the bottom of the element. Width and height are resizable (the height is
  the length of the line); it never rotates.
- **Activation bars**: narrow white bars on the line (`activations: [{ id, top, height }]`, local offsets). A
  double-click on the line adds a 60-high bar centred on the click; the panel lists bars (top / height, delete) and
  adds one.
- **Messages are connectors** whose ends carry `lifelineY` — the end's height measured from the lifeline's top.
  - The connector tool attaches an end that starts or ends on a lifeline (below its head) at that height. A message
    dropped on another lifeline is **horizontal**: its target height is the source's world y. Dropping back on the
    source lifeline (at least 8 units lower or higher) makes a **self-message** drawn as a loop on the right.
  - The end sits on the line, or on the edge of an activation bar when its height falls inside one (the side facing
    the other end).
  - Moving a lifeline moves its message ends with it; heights outside the line (after shortening) clamp to its end;
    heights inside the head clamp to the head's bottom.
  - Dragging a message end handle onto a lifeline re-attaches it at the new height (slanted messages are allowed).
- **Message kinds** in the connector panel when either end is on a lifeline: _Synchronous_ (filled arrow, solid),
  _Asynchronous_ (open arrow, solid), _Reply_ (open arrow, dashed). New lifeline-to-lifeline messages are straight
  and synchronous.
- **Editing**: double-click the head to rename (in-place input; Enter / Escape / blur commit); the panel has the kind
  (Object / Actor), header colour, font size and the activation list.
- **Toolbar**: the UML menu gets _Lifeline_ and _Actor_ (a lifeline with the actor head). A click places a 120 × 360
  lifeline centred on the pointer (as every create tool does; builder's call) and opens the name editor.

## Non-goals

- Combined fragments (alt / loop / opt boxes — frames or rectangles can stand in), create / destroy messages,
  found / lost messages, gates, automatic layout or message numbering, automatic activations derived from messages.
- Dragging activation bar edges on the canvas (the panel edits them; possible follow-up).
- Dragging a whole message up or down in one gesture (each end handle moves separately).

## Anti-goals

- Messages detaching or jumping to a different height when a lifeline is moved or resized.
- Breaking existing connectors: endpoints without `lifelineY` behave exactly as before.

## Constraints

- Element `type` is `VarChar(32)` — no migration; every type list gets `LIFELINE`.
- Property patches merge shallowly: concurrent edits of the activation list conflict as one property (accepted, as for
  entity columns).
- Pure geometry in `@board/canvas-engine` with plain numbers.

## Approaches

- **A. Lifeline element + connector ends with a height (`lifelineY`)** (picked): messages reuse connectors (labels,
  arrowheads, selection, undo, sync) and the 8b.3 row-anchor mechanism; one new optional endpoint field.
- **B. A whole sequence diagram as one element** (participants and messages as properties): a single lifecycle, but
  messages would need their own selection, labels and editing UI — duplicating connectors.
- **C. Loose arrows next to dashed lines** (the cheap variant): rejected by the user.

## Design

### Contracts and API

- `LIFELINE` in the element type lists; minimum size 60 × 80. `LifelineProperties`: `name` (≤ 128), `kind`
  (`object` | `actor`, default `object`), `activations` (≤ 100 × `{ id: 1–32 chars, top ≥ 0, height ≥ 8 }`, unique
  ids), `headerColor` (default `#e0e7ff`), `strokeColor` (`#1e293b`), `textColor` (`#111827`), `fontSize` (14).
- `ConnectorEndpointSchema` gains optional `lifelineY` (finite, 0 … `ELEMENT_MAX_SIZE`). The same-element rule
  becomes: allowed for two different entity columns **or** two `lifelineY`s at least 1 apart. The API domain rule
  accepts a same-element connector when the element is an `ENTITY` or a `LIFELINE`.

### Geometry (canvas engine, `lifeline.ts`)

- `lifelineLayout(fontSize, kind)`: head height `fontSize × 2.6` (object) or `fontSize × 4.6` (actor: figure
  `fontSize × 3` + name line); activation width 12.
- `lifelineAnchorY(height, layout, lifelineY)`: clamps to `[headHeight, height]`.
- `activationAt(activations, y)`: the bar containing a local y (the last one wins).
- `ConnectorEnd.row` gains optional `left` / `right` (local x of the two candidates). A lifeline end is
  `{ top: y, height: 0, left: cx − half, right: cx + half }` where `half` is 6 inside a bar, else 0. Self-loops then
  work unchanged (both ends carry a row on the same box).

### Web

- `endOf` resolves `lifelineY` on a `LIFELINE` into such a row; `canConnect` accepts the self-message case.
- Connector tool: `endpointAt` adds `lifelineY` below a lifeline's head; `targetAt` makes the target horizontal for a
  lifeline source on a different lifeline, refuses a self-message closer than 8. `addConnector` forces straight
  routing and synchronous heads when both ends are on lifelines.
- Moving an end handle (`moveConnectorEnd`) recomputes `lifelineY` when it lands on a lifeline, drops it otherwise.
- "Never rotated" generalises to entities, classes and lifelines (transformer, `normalizeBox`).
- `LifelineBody` (head / actor figure, dashed line, bars); `LifelineNameEditor` (`EDITING_LIFELINE` interaction);
  double-click on the line adds a bar; panel section; message-kind buttons in the connector section.

## Testing

- Contracts: lifeline limits; `lifelineY` optional; same-element rule for two heights.
- API: integration round trip of two lifelines and a message with `lifelineY`s; same-element rule for a lifeline.
- Engine: layout, clamping, activation lookup, row candidates with `left` / `right`, self-loop on a lifeline.
- Web: `endOf` (line, bar edge, clamping), connector tool (horizontal target, self-message, too-short self-message),
  `moveConnectorEnd` re-attaching, lifeline commands (rename, kind, activations) as single undo steps, name editor,
  message-kind buttons, UML menu items.
- Playwright full stack: two lifelines, a message between them, move one lifeline down and assert the message end
  follows (via the element list geometry), reload and assert `lifelineY` persisted.

## Left to the builder

- Exact head / actor proportions, dash pattern, icon shapes.
