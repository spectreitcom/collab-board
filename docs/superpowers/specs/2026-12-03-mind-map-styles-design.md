# Mind map styles (MM2b) — design

Extends the "Themes" section of `2026-12-02-mind-maps-design.md` (requested by the user on 2026-12-03). Still no custom
theme editor: everything below is a choice from built-in values. Recorded in ADR-020, addendum "MM2b – styles".

## Themes

Seven new built-in themes next to the five existing ones (ids fit `VarChar(16)`):

| id         | Label         | Character                                                                  |
| ---------- | ------------- | -------------------------------------------------------------------------- |
| `pastel`   | Pastel        | Light, soft pastel fills, rounded / capsule shapes, soft rainbow           |
| `midnight` | Midnight      | Dark navy background, neon (cyan / magenta / lime) borders and lines       |
| `graphite` | Graphite      | Dark grey background, amber accent, rectangles                             |
| `forest`   | Forest        | Light, greens and browns                                                   |
| `ocean`    | Ocean         | Light, blues and teals                                                     |
| `sunset`   | Sunset        | Warm light background, orange / coral / purple                             |
| `contrast` | High contrast | White background, black text and borders, thick lines, WCAG AAA (≥ 7 : 1) |

`Theme` gains `accent` (colour of `MONO` branch colouring) and `patternColor` (background dots / grid);
`ThemeLevelStyle` gains `borderWidth` (today the border is a hard-coded 1.5 px). All themes keep the existing test
invariants (text on fill and on background ≥ 4.5 : 1; `contrast` ≥ 7 : 1; eight rainbow colours).

## Map options (`mind_maps` columns, `UPDATE_MAP`)

| Setting            | Values                                                   | Default  | Effect                                                                                  |
| ------------------ | -------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------- |
| `branchColoring`   | `NONE` `RAINBOW` **`MONO` `LEVEL` `RAINBOW_FILL`**       | `NONE`   | see below                                                                               |
| `spacing`          | `COMPACT` `NORMAL` `SPACIOUS`                            | `NORMAL` | multiplies every layout gap (`hGap`, `vGap`, `levelGap`) by 0.6 / 1 / 1.5               |
| `lineWidth`        | `THIN` `NORMAL` `THICK`                                  | `NORMAL` | multiplies the theme's branch line widths by 0.6 / 1 / 1.6                              |
| `taperedBranches`  | boolean                                                  | `false`  | root → main topic connectors drawn as a filled shape tapering from 3× to 1× line width |
| `fontFamily`       | `SANS` `SERIF` `MONO` `HANDWRITTEN`                      | `SANS`   | font of every topic (system font stacks only, no web fonts are loaded)                  |
| `backgroundPattern`| `NONE` `DOTS` `GRID`                                     | `NONE`   | pattern in `theme.patternColor` that pans and zooms with the map                        |

Branch colouring (root and floating topics are never coloured):

- `RAINBOW` (unchanged): a branch takes `rainbow[branchIndex % 8]` for its lines and borders.
- `MONO`: every branch line and border is `theme.accent`.
- `LEVEL`: colour by depth — a topic at depth `d` (main topic = 1) gets `rainbow[(d − 1) % 8]`.
- `RAINBOW_FILL`: as `RAINBOW`, and main topics are filled with the branch colour; their text becomes `#ffffff` or
  `#111827`, whichever contrasts more with that fill.

Per-topic overrides always win over colouring.

## Topic style (`style` JSON, `UPDATE_TOPIC`; no migration)

New optional fields of `TopicStyleSchema` (missing / `null` = use the theme):

- `shape` gains `DIAMOND`, `HEXAGON`, `CAPSULE`, `PARALLELOGRAM`, `CLOUD`. The box is measured larger so that the
  content rectangle lies inside the outline; connectors still attach to the box edge midpoints (on a parallelogram
  they meet the box, not the slanted side).
- `borderWidth`: integer 0–8 (0 = no border). `borderStyle`: `SOLID` | `DASHED` | `DOTTED`.
- `textAlign`: `LEFT` | `CENTER` | `RIGHT` (default `CENTER`). `underline`, `strikethrough`: boolean.
- `lineColor` (`#rrggbb`, nullable) and `lineWidth` (0.5–12, step 0.5, nullable): the branch line leading into this
  topic **and into all its descendants**, unless a descendant sets its own. Precedence for a line: own override →
  nearest ancestor override → branch colouring → theme × `lineWidth` scale.

The Format panel gets a colour palette (the theme's rainbow + neutrals, plus the existing custom colour input) for
fill, border, text and line colour, and a theme picker with small previews.

## Compatibility

- Old snapshots / journal entries / offline queue entries without the new settings fields are filled with the
  defaults (as MM2 did for MM1 queue entries); the IndexedDB schema version stays unchanged.
- The server only validates and stores values; all drawing stays on the client (`@board/mindmap-engine` + web).
- Undo / redo covers the new settings and style fields like the existing ones.
