# Diagram connectors: labels and notation arrowheads — design

Status: approved · Date: 2026-12-02 · Size: small change (part 1 of the diagramming tools roadmap)

## Intent

The user wants to plan programming algorithms, business processes, database schemas (entities and relations) and UML
diagrams on the board. Every one of those notations depends on connectors that today cannot carry text and only
have a plain arrowhead. This change lays that foundation; the diagram-specific elements come in later parts.

Roadmap (order proposed by the agent, accepted implicitly; each part gets its own design):

1. **Connectors** (this document): labels, notation arrowheads.
2. Algorithms: flowchart symbols (terminator, input/output, subprocess, loop), quick "add next step".
3. Database (ER): entity as a table with columns (name, type, PK/FK) and relations.
4. UML: class with attribute/method compartments; later sequence and state diagrams.
5. Business processes: swimlanes, events, gateways.

Decided by the user: diagrams are **drawings only** for now — no SQL/Prisma generation or import, so entity/class
contents can stay plain text (relevant to parts 3–4).

## Goals

- A connector can show up to three labels: near the start, in the middle, near the end (e.g. `yes` on a decision
  branch, `places` as a relation name, `1` / `0..*` multiplicities at the ends).
- Labels move with the connector when attached elements move, sync in real time and undo/redo like any property.
- Each end can use a notation arrowhead: flowchart, UML and ER (crow's foot) sets.

## Non-goals

- Free-floating or draggable label positions, rich text in labels, per-label styling.
- Manual waypoints / route editing.
- Any diagram-specific elements (parts 2–5).

## Anti-goals

- Breaking existing boards: stored connectors without labels or with `none`/`arrow` heads must load and render
  exactly as before.
- Labels as separate elements needing their own lifecycle and sync.

## Approaches considered

- **A. One middle label** — simplest, but cannot express end multiplicities that ER and UML need.
- **B. Three label slots (start / middle / end) stored in the connector** — **chosen by the user.** Covers all four
  notations; labels are connector properties, so movement, sync and history come for free.
- **C. Labels as separate TEXT elements attached to the connector** — flexible formatting, but needs position sync,
  cascade delete and realtime handling; rejected as too much complexity for little gain.

## Design

**Contract (`@board/contracts`, `ConnectorPropertiesSchema`):**

- `startLabel`, `middleLabel`, `endLabel`: strings, each max `CONNECTOR_LABEL_MAX_LENGTH` (agent's call: 200).
  Flat fields rather than a nested `labels` object (agent's call, made while planning): property patches are merged
  shallowly on the client and in the API, so two people editing different slots at once must not overwrite each
  other. Optional in the schema so existing stored connectors stay valid; a missing value reads as an empty string.
  New connectors are created with empty labels.
- `ArrowheadSchema` extended from `none | arrow` to:
  - general: `none`, `arrow` (filled, existing), `open-arrow`, `circle`;
  - UML: `triangle` (hollow, generalization), `diamond` (hollow, aggregation), `diamond-filled` (composition);
  - ER: `er-one`, `er-only-one`, `er-zero-or-one`, `er-many`, `er-one-or-many`, `er-zero-or-many`.

**Geometry (`@board/canvas-engine`):** pure functions for the point and direction at a given position along a route
(straight, orthogonal polyline, bezier) — used to place end labels a fixed distance from each end (offset to the
side of the line) and the middle label at the route's midpoint, and to orient arrowheads. Unit-tested.

**Rendering (web):** `ConnectorNode` switches from Konva `Arrow` to a single custom Konva `Shape` whose scene
function draws the route, the per-end arrowheads and the labels (agent's call, made while planning: the drag code
already updates the connector node's `points`/`bezier` attributes imperatively, and a single shape keeps that path and
the PNG export working unchanged). The line is shortened where a head needs it (filled/hollow heads must not show the
line through them).
Labels render as text with a background matching the board so the line does not cross the text; constant readable
size relative to stroke width (agent's call).

**Editing:**

- Properties panel, connector section: three text inputs (Start / Middle / End label) and two arrowhead selects
  grouped by notation, replacing today's two checkboxes.
- Double-click on a connector opens an inline input for the label slot nearest the click point (start / middle /
  end by position along the route); Enter/Escape/blur commits, as with frame titles.

**API:** validation uses the shared contract; no migration needed (properties are JSON). Element-property tests in
the API cover old-shape connectors and the new fields.

## Left to the builder

- Exact head sizes, label offsets and font size; hit-testing for label double-click.
- Whether to add an ADR (the change extends the spec's connector properties — spec 10.6 lists "arrowhead
  configuration", so it is within scope; an ADR is needed only if the builder deviates from the spec).
- Plan/progress entries: add a new phase to `docs/IMPLEMENTATION_PLAN.md` for the diagramming roadmap.
