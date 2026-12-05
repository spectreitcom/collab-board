# UML class — design

Status: approved (the user chose the order class → state → sequence → business processes and asked to start without
further questions; the calls below are the agent's) · Date: 2026-12-05 · Size: project (Phase 8b.4, part 1 of 3)

## Intent

The user plans software on the board. After flowcharts (8b.2) and ER entities (8b.3) the next missing piece is the
UML class box: a name compartment, an attributes compartment and an operations compartment. Connectors with UML
heads (inheritance triangle, aggregation / composition diamonds, open arrow) already exist since 8b.1, so a class
element is what is needed to draw class diagrams.

Diagrams stay **drawings only** (decided in 8b.1): no code generation or import, no validation of member syntax.

## Goals

- **Class element** (`UML_CLASS`): three compartments separated by lines.
  - Header: optional stereotype drawn as `«interface»` (smaller, above the name), the class name bold and centred;
    an **abstract** class has its name in italics.
  - Attributes and methods: one left-aligned line per member, free text (`+ name: String`, `- save(): void`). A
    **static** member is underlined (UML convention).
  - An empty compartment is still drawn (a short strip), as UML allows.
- **Typing on the board** (same feel as entities and mind maps):
  - Double-click the header → edit the name; a member → edit that member; an empty compartment → add its first
    member and edit it.
  - Enter on a non-empty member commits it and starts a new member right below it in the same compartment; Enter on
    an empty member deletes it and closes the editor (so "Enter, Enter" ends a list).
  - Tab / Shift+Tab move to the next / previous member across compartments (name ↔ first attribute ↔ … ↔ last
    method); past the ends the editor closes (Tab) or goes to the name (Shift+Tab).
  - Backspace in an empty member deletes it and edits the previous member of the same compartment (or the name).
  - Escape / clicking outside commits and closes; a member left empty is removed instead (it would be a blank line).
- **Properties panel:** stereotype (text input), abstract toggle, attribute and method lists (text, static toggle,
  move up / down, delete, add), header colour (shape palette), font size.
- **New class:** a "Class" item in a new toolbar **UML** menu (which the state and sequence parts will extend). Click
  places a 240-wide class centred on the pointer, drag sets the width; the name editor opens with `ClassName`
  selected. Default members: none (both compartments empty).
- Connectors attach to the class box sides as to any other element (no per-member attachment).

## Non-goals

- Member-level connector attachment, parsing member text (visibility, types, parameters), validation.
- Generics / template parameters box, interface lollipop notation, packages, notes with anchors.
- Code generation or import (TypeScript, Java, PlantUML).
- Collapsing compartments.

## Anti-goals

- A class becoming several elements.
- Breaking entities: the generalisation of "derived height, never rotated" must keep 8b.3 behaviour identical.

## Constraints

- Same as 8b.3: element `type` is `VarChar(32)` (no migration); every element type list gets `UML_CLASS`; property
  patches merge shallowly (two people editing members of the same class at once: one edit wins — accepted, as for
  entity columns).
- Pure geometry in `@board/canvas-engine` (numbers only).

## Approaches

- **A. New element type with member lists, sharing the entity's mechanisms** (derived height, no rotation,
  left/right resize only, in-place editor overlay). Picked: one lifecycle, cheap undo/sync, mirrors a proven design.
- **B. Extend `ENTITY` with a `kind`.** Rejected: columns (name/type/PK/FK, row attachment) and members (one text
  line, static flag, two lists) differ; one schema with optional fields would be confusing in contracts and panel.
- **C. Class as a frame with text elements.** Rejected for the same reasons as 8b.3 option B.

## Design

### Contracts

- `UML_CLASS` added to `CanvasElementTypeSchema`, `EditableElementTypeSchema`, `ELEMENT_MIN_SIZE` (`120 × 4`),
  properties map, draft schema; API `ELEMENT_TYPES`.
- `UmlClassProperties`:
  - `name`: string ≤ 128; `stereotype`: string ≤ 64 (empty = none); `abstract`: boolean
  - `attributes`, `methods`: arrays (≤ 100 each) of `{ id: 1–32 chars, text: string ≤ 256, static: boolean }`; ids
    unique across both lists
  - `headerColor` (default `#fef3c7`), `fillColor` (`#ffffff`), `strokeColor` (`#1e293b`), `textColor`
    (`#111827`), `fontSize` (14)

### Geometry (canvas engine, `uml-class.ts`)

- Layout from the font size: name line `fontSize × 2.2`, stereotype line `fontSize × 1.2` (only when non-empty),
  member row `fontSize × 1.6`, compartment padding `fontSize × 0.3` above and below the rows, empty compartment
  `fontSize × 0.8`, horizontal padding 10.
- `umlClassHeight(fontSize, hasStereotype, attributeCount, methodCount)`.
- `umlClassHitAt(box, metrics, point)` → `'header'`, `{ section, index }` for a member row, `{ section, index: -1 }`
  for the empty compartment or the padding of a compartment, or null outside.
- `umlClassRowRect(box, metrics, section, index)`.

### Web

- Generalise the entity-only branches into "derived height" element types (`ENTITY`, `UML_CLASS`): `normalizeBox`
  takes the derived height, the canvas store re-derives it from the merged properties on every patch, the
  transformer disables rotation and shows only left/right anchors when only such elements are selected, and
  re-derives their height in a mixed transform.
- `uml-class-commands.ts`: rename, set stereotype / abstract, update member (text, static), add member after, delete,
  move (within its compartment), set font size — each one undo step, height written with the properties.
- `uml-class-keyboard.ts`: pure next-target logic for Enter / Tab / Shift+Tab / Backspace.
- `UmlClassEditor` overlay (input over the edited line), interaction mode `EDITING_UML_CLASS`. Its target is the
  name, a member, or `{ insertInto, after }` — a member to insert, which the editor creates (one undo step) and then
  edits; double-click on an empty compartment and Enter both go through it, so `editor-commands` never imports the
  class commands (no import cycle).
- `UmlClassBody` rendering; panel section with member lists; toolbar UML menu modelled on the Flowchart menu.

## Testing

- Contracts: limits, duplicate member ids across lists, defaults.
- API: integration round trip of a class.
- Engine: height with / without stereotype and empty compartments; hit test for header, rows, empty compartments.
- Web: commands keep height in sync and are single undo steps; keyboard logic; editor component (Enter adds,
  Enter on empty closes, Backspace deletes); toolbar menu creates a class; transformer rules shared with entities.
- Playwright full stack: create a class, type the name, add an attribute and a method with Enter, reload, assert the
  members persisted.

## Left to the builder

- Exact visuals (stereotype size, separator weights), menu icon.
