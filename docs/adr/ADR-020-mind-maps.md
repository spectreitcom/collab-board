# ADR-020 – Mind Maps as a Board Kind with a Mindmaps Context

- **Status:** Accepted — Phase 8c, part MM1 implemented
- **Date:** 2026-12-02
- **Design:** [`docs/superpowers/specs/2026-12-02-mind-maps-design.md`](../superpowers/specs/2026-12-02-mind-maps-design.md)

## Context

The user asked for an advanced, keyboard-first mind-mapping tool modelled on XMind, as a separate document rather
than an element on a whiteboard. The specification only lists mind maps as a future element type (spec 10.1) and puts
"complex mind map layouts" outside the MVP (spec 36), so this is an extension of the specification.

Mind maps must be listed, shared and permissioned exactly like boards (workspace roles, board roles, invitations, share
links, favourites), while their content — a tree of topics laid out automatically — has nothing in common with the
free-form canvas. Typing must never be lost, including offline and when the tab is closed (decided by the user), and
the data model must allow real-time co-editing later without changes.

## Decision

- **A board kind.** `Board` gets an immutable `kind: WHITEBOARD | MIND_MAP` (enum `board_kind`, existing rows default
  to `WHITEBOARD`), chosen in the "New board" dialog. Access stays in `BoardAccessPolicy`; `BoardAccessSummary` (the
  `BoardDirectory` port) carries `kind`. Both kinds open at `/boards/$boardId`. The canvas rejects mind-map boards and
  the collaboration gateway refuses to join their rooms (`409 CONFLICT`, reason `WRONG_BOARD_KIND`).
- **A `mindmaps` bounded context** (`apps/api/src/modules/mindmaps`, full layering) owns the content: tables
  `mind_maps`, `mind_map_topics`, `mind_map_operations` (journal, same shape as `board_operations`) and
  `mind_map_view_states`, cascading from `boards`. It authorizes through `BoardDirectory` like `CanvasAccess` does and
  rejects whiteboards with the same `WRONG_BOARD_KIND` reason. REST under `/api/v1/boards/:boardId/mindmap`.
- **The root topic id equals the board id.** `Topic.isRoot` is `id === boardId` (never `parentId === null`, which MM3
  floating topics will also have). A new map is never empty: until the first commit the read model returns a virtual
  root "Central Topic"; the first commit creates the `mind_maps` row and the root together. No event or port between
  boards and mindmaps is needed for creation.
- **Operations and concurrency.** Batches `{ operationId, boardId, clientId, baseRevision, operations[] }` (≤ 200) of
  `ADD_TOPIC`, `UPDATE_TOPIC`, `MOVE_TOPIC`, `DELETE_TOPIC`, `RESTORE_TOPIC`, `UPDATE_MAP`; one batch = one revision,
  idempotent by `operationId`; every operation on an existing topic carries `expectedVersion` (ADR-009). Structural
  rules so that no keyboard work is silently lost:
  - adding, moving or reordering children does not bump the parent's version;
  - an add or move whose parent was deleted meanwhile is re-attached to the nearest surviving ancestor (ultimately the
    root) and reported as a `REATTACHED` resolution;
  - a move that would create a cycle is rejected for that operation only (`MOVE_REJECTED`), the rest commits;
  - only a same-topic `UPDATE_TOPIC` / settings version mismatch rejects the batch (`409 VERSION_CONFLICT` with the
    authoritative states); the client shows the user's lost text in the conflict notice;
  - deletion is soft and covers the subtree; `RESTORE_TOPIC` brings a subtree back (undo).
- **Folding is per-user view state**, not document content: `mind_map_view_states (board_id, user_id, collapsed[])`,
  unversioned, outside the journal and undo history, saved by viewers and on archived maps too.
- **Layout is computed on the client** by the new pure TS package `@board/mindmap-engine` (tree, ordering, layouts
  `MAP` / `LOGIC_RIGHT` / `ORG_DOWN`, structure edits, spatial navigation); the server stores only the tree and the
  layout setting.
- **Unsaved edits survive offline and tab close** — a deliberate, limited deviation from ADR-016. Each editor tab
  mirrors its pending work (the batch being sent plus changed topics) to IndexedDB (`board-mindmaps` / `queues`, key
  `[boardId, userId, clientId]`) and holds the Web Lock `mindmap-queue:<clientId>`. The next editor of the same map and
  user adopts queues whose lock is free, re-sends the in-flight batch with its original `operationId` (applied at most
  once) and the rest as new batches. Rejected batches are split until the failing operations are isolated; only those
  are dropped and their text is reported. Queues of a user who lost access are discarded with a notice. This is not
  offline-first: maps that were never loaded cannot be opened offline, and the whiteboard canvas is unchanged.

## Alternatives

1. **Board kind plus a `mindmaps` context** — chosen (above): sharing, roles, invitations, share links, listings and
   favourites work unchanged; the mind-map domain is fully separate.
2. **A separate `MindMap` aggregate with its own permissions and sharing** — the cleanest boundary, but it duplicates
   roles, invitations, share links, listings and favourites (roughly 30–40 % more work) and two copies to maintain.
3. **Mind maps as element types on the whiteboard canvas** — rejected: the user wants a separate document, and
   automatic layout conflicts with free positioning on a canvas.

For concurrency, "sharing with roles, optimistic saves, live co-editing later" was chosen over full live collaboration
from the start (roughly twice the initial work).

## Consequences

- Existing whiteboards are unaffected (default kind `WHITEBOARD`; covered by an E2E regression test).
- Two people may edit the same map, but in MM1 they see each other's changes only after a save (the client pulls
  `changes?afterRevision=` when the committed revision skips ahead) or when the tab becomes visible again. Live
  co-editing will broadcast the same journal over Socket.IO later, without changing the operation format.
- COMMENTER acts as VIEWER on mind maps until comments exist (Phase 8.3).
- Board duplication does not copy mind-map content yet (planned for MM4).
- IndexedDB and Web Locks are required for the offline queue; without them edits are still saved online, but not kept
  across tab close.
- The remaining XMind features (notes, markers, styles, relationships, boundaries, summaries, floating topics, export,
  focus mode) are delivered in parts MM2–MM4 of Phase 8c.

## Addendum (2026-12-02): MM2 – content

Decisions made while implementing topic content, recorded here rather than in a new ADR:

- **Content lives on the topic row** (`note`, `markers`, `labels`, `hyperlink`, `image`, `style`) and the appearance on
  `mind_maps` (`theme`, `branch_coloring`, `line_style`); `UPDATE_TOPIC` / `UPDATE_MAP` carry any subset of the
  fields, and unchanged values bump no version. Topic images reference assets of the same board (ADR-013) through the
  new `ASSET_DIRECTORY` port; anything else is `422 ASSET_NOT_USABLE`. Deleting an asset later leaves a dangling
  reference, drawn as a broken-image placeholder.
- **Notes are Markdown rendered with `react-markdown` 10.1.0** without raw HTML. Links are allowed only as absolute
  `http:`, `https:` or `mailto:` URLs (no relative URLs — a note has no base path, and `//host` or `\host` forms must
  not slip through); they open in a new tab with `noopener noreferrer`. **Markdown images are rendered as links, never
  as `<img>`**, so a note cannot load remote content (tracking pixels); topic images cover embedded pictures.
- **Shortcuts:** the note opens with **Mod + Shift + Enter** (not Mod + Shift + N, which Chrome, Firefox and Safari
  reserve for a private window); Mod + 1…9 / 0 set or clear the priority marker, Mod + L edits labels, Mod + K the
  hyperlink and Mod + F opens the editor's own search (the browser's find cannot see a canvas). The handlers call
  `preventDefault`, so these keys skip the browser's own action wherever the browser lets a page override it.
- **Search unfolds locally only.** Hits in folded branches are shown by unfolding their ancestors in a separate,
  temporary set (`searchRevealed`), never saved as view state; closing the search folds them again, unless the user
  edited inside such a branch — then it becomes a normal unfold (saved).
- **Layouts and themes are computed on the client** (`@board/mindmap-engine`: `LOGIC_LEFT`, `TREE`, line styles,
  five built-in themes, branch colouring); the server only validates and stores the setting values.
- **The mindmaps domain imports types from `@board/contracts`** (type-only: `MarkerId`, `TopicStyle`, `TopicImage`,
  `TopicChanges`, `MapChanges`, `ThemeId`, `BranchColoring`, `LineStyle`). These are closed value vocabularies (enums,
  marker ids, the shape of a style override) that the domain stores as-is and the API validates with the same Zod
  schemas; redeclaring them in the domain would duplicate the lists and let them drift. `import type` is erased at
  compile time, so the domain still has no runtime dependency (no Zod, no framework) and remains testable in isolation.
  Behaviour (invariants, no-op detection, versioning) stays in the domain; only vocabulary is shared.
- **Offline queues saved by MM1 editors** lack the content fields and map appearance; adopting them fills in the
  defaults (`normaliseQueueEntry`), so they draw and send only their real changes. The IndexedDB schema version is
  unchanged (no migration of stored entries is needed). If such a topic changed on the server meanwhile, its
  `UPDATE_TOPIC` carries the default content fields next to the real change; it is sent with the version the user
  edited, so the server answers with a version conflict instead of wiping the content. The current conflict handling
  takes the server state and drops the local change (the lost title is reported); there is no "keep mine"
  resolution. Any future one must not re-apply the filled-in defaults of an adopted MM1 entry.

## Addendum (2026-12-03): MM2b – styles

Decisions made while implementing the style options (spec `docs/superpowers/specs/2026-12-03-mind-map-styles-design.md`):

- **Built-in values only, no theme editor.** Twelve built-in themes (seven new: `pastel`, `midnight`, `graphite`,
  `forest`, `ocean`, `sunset`, `contrast`), five branch colouring modes, three spacing and three line width steps, a
  tapered-branches switch, four font families and three background patterns. Users choose values; they cannot define
  or save their own themes. The theme definitions live in `@board/mindmap-engine`; the server only validates and stores
  the identifiers (new `mind_maps` columns, migration `20261203095749_mindmap_styles`). Topic style fields are part of
  the existing `style` JSON (no migration). Every new field has a default in the contracts, so old snapshots, journal
  entries and offline queue entries stay valid, and old maps look exactly as before (`NORMAL` spacing and line width
  reproduce the previous numbers, `SANS` is the previous font stack, theme border width 1.5 px).
- **System fonts only.** `SANS` / `SERIF` / `MONO` / `HANDWRITTEN` are system font stacks (`FONT_STACKS` in the web
  app); no web fonts are downloaded. The handwritten face therefore differs between systems (Segoe Print, Bradley
  Hand, Comic Sans MS, …), and topic sizes are measured with whatever font the browser picks.
- **Line overrides are inherited by the branch.** A topic's `lineColor` / `lineWidth` applies to the line leading into
  it and into all its descendants, unless a descendant sets its own. Precedence: own override → nearest ancestor
  override → branch colouring → theme × map line width scale. Clearing an override (`null`) falls back along the same
  chain.
- **`UNDERLINE` shape keeps a 2 px minimum for the theme width.** When the topic has no own `borderWidth`, its
  underline is drawn at least 2 px wide, so old maps look as before MM2b. An explicit `borderWidth` is drawn as set
  (1 draws 1 px; 0 hides it).
- **Border width, border style and text alignment are cleared only by "Reset style".** These fields have no `null`
  value in the contract (unlike colours and line overrides), so the Format panel offers no per-field reset for them;
  "Reset style" removes the whole override object.
- **The selection outline stays rectangular** (the topic's box) for every shape, including diamond, hexagon,
  parallelogram and cloud. Connectors also attach to the box edge midpoints, not to the slanted outline. The drag
  preview is a rectangle too (accepted). Every shape takes pointer events over its whole box, corners included.
- **No line controls for the root.** The root has no incoming branch line, so the Format panel hides Line colour and
  Line width when the primary selected topic is the root. The model is unchanged: a `lineColor` / `lineWidth` stored
  on the root (e.g. by an earlier build of this branch) is still inherited by the whole map; "Reset style" clears it.
- **Text alignment spans the content width.** With `LEFT` / `RIGHT` the title row (markers, title, indicators) spans
  the content width, so a one-line title moves even when the image or the labels are wider; `CENTER` keeps the row
  centred. The box size does not depend on the alignment.
- **New themes meet WCAG 1.4.11.** In the seven new themes the accent, every rainbow colour and every level's line
  colour have at least 3:1 contrast against the background (tested); the five original themes are unchanged.
- **Tapering applies to connectors from the visible root.** With `taperedBranches` on, connectors leaving the root of
  the drawn tree are filled shapes tapering from 3× to 1× the line width; other connectors are unchanged. When a later
  part (MM4 focus mode) draws a sub-branch as the root, its connectors taper instead.

## Addendum (2026-12-03): MM3 – structure

Decisions made while implementing relationships, boundaries, summaries and floating topics:

- **Ranges are an explicit member list, normalised by the server.** The spec describes a boundary / summary range as
  first and last child id; boundaries and summaries instead store `memberIds` (1–500 children of `parentTopicId`) in one
  table, `mind_map_ranges` (`kind` `BOUNDARY` | `SUMMARY`), instead of `mind_map_boundaries` / `mind_map_summaries`.
  At the end of every batch that changes the parent's children (add, move, delete or restore of a child) the list is
  normalised, reported as `RANGE_NORMALISED` when it changes:
  1. _Newcomers replace a member (S12b, S12c)._ A newcomer (a topic that became a child of the parent in the batch, as
     in the next step) that is now the parent of a member takes that member's place, so inserting a parent over the
     first, last or only member keeps the range (a summary keeps its summary topic subtree). A newcomer whose parent
     before the batch was a member (before the batch or now) that is no longer a child of the parent takes that
     member's place too (unwrap: the undo of insert parent). Wrap and unwrap are exact inverses, whatever the id tiebreak between the new
     parent and the member that share an order key.
  2. _Newcomers join._ A topic that became a child of the parent in the batch (`ADD_TOPIC`, insert parent = add plus
     move, `MOVE_TOPIC` in from another parent or from floating, `RESTORE_TOPIC`) and sits strictly between two members
     (the first and the last member in current sibling order) joins the members. Enter on a member therefore keeps the
     range and adds the new sibling to it.
  3. _Longest run._ The list is replaced by its longest contiguous run of live ordinary children (first run wins a tie);
     an empty run deletes the range.

  Children that were children already (a reorder) never join, so reordering a sibling into a range and members leaving
  (move out, delete) shrink it to the still-contiguous part, as the spec says, and the rule stays valid under
  concurrent reorders. The server (`range-rules.ts`), the web client (`model/structure.ts`, also used to predict the
  server's result in the batch builder) and the client's fake server share this one function,
  `normalizeRange(members, orderedChildren, newcomers, { parentOf, parentBefore, membersBefore })`. A range add
  normalises its requested members without newcomers. Restoring a range whose parent is deleted restores nothing: the
  range (and a summary's topic) are reported unchanged with `RANGE_NORMALISED`.

- **Summary topics are created and deleted by the server with their summary.** `ADD_SUMMARY` creates the topic,
  `DELETE_SUMMARY` deletes its subtree, `RESTORE_SUMMARY` restores it; the client never sends topic operations for a
  summary topic whose summary is added, deleted or restored in the same batch. `RESTORE_TOPIC` of a summary topic
  restores its summary too; a summary topic is never re-attached elsewhere — if its parent is gone, both stay deleted
  and the restore is reported as `RANGE_NORMALISED`.
- **Client batch order.** Batches are ordered: topic adds and restores (parent first; a new floating topic is its
  `ADD_TOPIC` under the root followed by the `MOVE_TOPIC` detaching it) → range adds and restores (summaries before
  boundaries) → relationship adds and restores → updates (topics with their moves, then ranges, then relationships) →
  deletes (relationships, ranges, then topics, topmost only). The server normalises a range add's members immediately,
  before the batch's later moves, so a range add over a parent that gains, loses or reorders a child by `MOVE_TOPIC` in
  the same batch is held for the next batch (one extra round trip; moves under a summary topic created in the same
  batch do not count). A held summary also holds the moves and relationships that need its summary topic.
- **No ranges across both sides of a `MAP` root.** Boundaries and summaries need siblings on one side; a selection of
  root children on both sides creates nothing (server data spanning both sides is drawn on the first side only).
  Boundaries take no layout space.
- **Shortcuts:** relationship **Mod + R**, boundary **Mod + Shift + B** (Mod + B stays free for bold), summary
  **Mod + ]**. The handlers call `preventDefault` on editable maps (reload, the bookmarks bar / library / favourites
  bar, and "forward" on macOS); Mod + Shift + R and Mod + Shift + ] stay with the browser. On layouts where `]` needs
  AltGr (German: AltGr + 9) Mod + ] cannot be pressed; the toolbar and the context menu offer the same action.
- **Floating topics** are created by a double click on empty canvas (after two clean clicks — not after a pan, a box
  selection or a handle press) and detached by dragging a topic more than 80 screen px away from every topic box
  (including its own subtree's); the drop indicator says `Detach as floating topic`. A floating topic dropped onto a
  topic is attached; dropped more than 80 screen px from every box outside its own subtree it moves (only floating
  topics can be positioned), so it can be nudged by any distance. Dropped back at its position it changes nothing.
- **Structure selection and tools are UI state.** Selecting a relationship or a boundary, the relationship tool and the
  label / title being edited are not recorded in the undo history; undo of a delete brings the object back without
  reselecting it.
