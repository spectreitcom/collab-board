# UML state diagram — design

Status: approved (the user asked to start without further questions; the calls below are the agent's) · Date:
2026-12-05 · Size: small change (Phase 8b.4, part 2 of 3)

## Intent

Let the user draw UML state machines: states, the initial and final pseudo-states, choices, forks / joins, and
transitions labelled `event [guard] / action`. Transitions are connectors with labels (8b.1); what is missing is a
quick way to place the state symbols. Diagrams stay drawings only.

## Goals

- The **UML** menu (added with the class) gets five more items:
  - **State** — a rounded rectangle (radius 16, white fill, dark stroke, 160 × 80) whose text editor opens at once;
    internal activities (`entry / …`) are just more lines of its text.
  - **Initial state** — a filled dark circle, 28 × 28.
  - **Final state** — a new shape `FINAL_STATE`: a ring with a filled dot inside, 32 × 32.
  - **Choice** — a small diamond, 40 × 40.
  - **Fork / join** — a dark bar, 120 × 8.
- Everything except the final state reuses existing shape types with preset size and properties, so the "+" next-step
  handles, connectors, colours and text work as for any shape (a "+" from a state adds another state with a
  transition).

## Non-goals

- Composite states with regions, history pseudo-states, entry / exit points, a dedicated transition label editor
  (connector labels already exist), state machine validation.

## Approaches

- **A. Presets of existing shapes + one new shape for the final state** (picked): almost no new model; the only new
  type is the bullseye, which no existing shape can draw.
- **B. Dedicated `UML_STATE` element with compartments** (like the class): heavier, and the single text block
  already covers name + internal activities.
- **C. All presets, final state as an ellipse with a thick border**: does not look like UML's bullseye.

## Design

- Contracts: `FINAL_STATE` joins `ShapeElementTypeSchema` (shape properties: `fillColor` = ring background,
  `strokeColor` = ring and dot); minimum 4 × 4; API `ELEMENT_TYPES`. Hit shape: ellipse.
- Web: `FINAL_STATE` is drawn as an ellipse with the shape's fill and stroke plus an inner ellipse at 55 % filled with
  the stroke colour; text (if any) is drawn like other shapes. Not a next-step source (nothing follows a final
  state).
- Tool presets: `createTool(id, type, preset)` with an optional size, property overrides and "open the text editor
  after creating"; `addElement(type, rect, properties?)` merges the overrides into the type's defaults.
- Tools `uml-state`, `uml-initial`, `uml-final`, `uml-choice`, `uml-fork` in the UML menu, each with an icon.

## Testing

- Contracts / API: `FINAL_STATE` accepted (unit) and round-trips (integration).
- Web: presets create the right type, size and properties; the state preset opens the text editor; final state model
  functions (label, hit shape, not a next-step source); UML menu lists the items.
- Playwright: place a state (type its name), an initial and a final state, connect initial → state, reload, assert
  types and the connector persist.
