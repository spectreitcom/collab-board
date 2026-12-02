# Mind maps — design

Status: approved · Date: 2026-12-02 · Size: project (new bounded context, delivered in four parts)

## Intent

The user wants an advanced mind-mapping tool in the app, modelled on the most important XMind features. A mind map is
its **own document**, not an element on a whiteboard. The user will use it for **learning** (breaking a subject into
concepts with notes, folding branches to review piece by piece), **planning** (projects, tasks, ideas with priorities
and progress) and "many other things", so the tool must not force a single shape.

The top requirement is **fast keyboard writing**: create, navigate and restructure a map without touching the mouse,
with the layout recomputed automatically so nothing ever needs to be dragged into place.

This extends the specification: spec 10.1 lists mind maps only as a future element type and section 36 puts "complex
mind map layouts" outside the MVP. The deviation is recorded in ADR-020 (to be written in part 1).

## Goals

- Separate mind-map documents in a workspace, listed, shared and permissioned exactly like boards.
- Keyboard-first editing in the spirit of XMind (shortcut table below); typing on a selected topic starts editing.
- Automatic layouts switchable per map: balanced mind map, logic chart (right / left), org chart (down), tree
  (indented list-like).
- The XMind content model: topics with notes, markers, labels, hyperlinks and images; relationships, boundaries,
  summaries and floating topics.
- An **outliner view** of the same map (nested bullet list with the same keyboard model) for fast writing and linear
  reading.
- Themes and per-topic styling; branch colouring.
- Folding, focus on a branch (drill down), search, zen mode.
- Export to PNG and Markdown; paste indented text / Markdown lists to create a subtree.
- Sharing with roles (EDITOR / COMMENTER / VIEWER), invitations and share links — reused from the boards context.
- Saves are server-authoritative operations with a revision journal, designed so that **real-time co-editing can be
  added later** without changing the data model or operation format.

## Non-goals (for now)

- **Real-time co-editing** (live cursors, presence, instant propagation). Decided by the user: later. Two people may
  edit the same map, but they see each other's changes only on save / refresh (see Concurrency).
- Multiple sheets per document (XMind workbooks), per-branch layout overrides, manual positioning of attached topics.
- Importing `.xmind` files, exporting PDF / SVG / OPML, Gantt / presentation (pitch) mode, brainstorming mode,
  AI generation, templates gallery (templates come with Phase 9).
- Comments on topics (Phase 8.3 delivers comments for boards; mind maps can adopt them afterwards). Until then the
  COMMENTER role behaves as VIEWER on mind maps.
- Rich text inside topic titles (bold/italic per word). Styling is per topic.
- Mind maps embedded inside whiteboards and whiteboard elements inside mind maps.

## Anti-goals

- Anything that makes keyboard writing slower than in XMind: a save button, a modal per topic, losing focus after
  creating a topic, lag between a keystroke and the new topic appearing (optimistic UI; target < 16 ms per local edit on
  a 2 000-topic map).
- Duplicating the boards context's sharing / permission / listing logic.
- A layout that jumps unpredictably: inserting a topic must not reorder or flip unrelated branches.
- Breaking existing whiteboards: every existing board becomes kind `WHITEBOARD` and behaves exactly as before.

## Constraints

- Architecture rules from `AGENTS.md`: domain layer without framework imports, CQRS commands/queries, modules talk via
  ports, DTOs only at the API boundary, `DomainException` subclasses, `TransactionManager.run()` for multi-aggregate
  writes.
- Frontend: feature folder `apps/web/src/features/mindmaps/`, TanStack Query for server state, Zustand for editor
  state, canvas only on the client, Konva for rendering (ADR-006).
- Shared, framework-free code in packages (ESM, `.js` import extensions).
- Pinned dependency versions; any new package checked for engines / peer compatibility.

## Approaches considered

1. **Board gets a document kind; mind-map content lives in a new `mindmaps` context** — **chosen by the user.**
   Workspace membership, roles, invitations, share links, favourites, recent and the dashboard work unchanged; the
   mind-map domain (topic tree, layout, styling, operations) is fully its own module and tables.
2. **A fully separate `MindMap` aggregate with its own permissions and sharing** — cleanest boundary, but duplicates
   roles, invitations, share links, listings and favourites (≈ 30–40 % more work) and two copies to maintain.
3. **Mind map as element types on the existing whiteboard canvas** — rejected: the user wants a separate document, and
   automatic layout conflicts with free positioning on a canvas.

Concurrency option chosen by the user: **sharing with roles, saves with optimistic concurrency, live co-editing
later** (option B), over full live collaboration from the start (option A, roughly twice the initial work).

## Design

### Bounded contexts and ownership

- **Boards** owns the document container. `Board` gets an immutable `kind: WHITEBOARD | MIND_MAP` set at creation
  (migration defaults existing rows to `WHITEBOARD`). Everything about access stays in `BoardAccessPolicy`.
  `BoardAccessSummary` (shared `BoardDirectory` port) gains `kind`.
- **Canvas** rejects operations and snapshots for boards whose kind is not `WHITEBOARD` (new domain exception, 404/409
  via the error contract — builder's call which).
- **Mindmaps** (new, `apps/api/src/modules/mindmaps/`, full layering) owns the content. It authorizes through
  `BoardDirectory` exactly like `CanvasAccess` does, and rejects boards whose kind is not `MIND_MAP`.
- Creating a mind map = `CreateBoard` with `kind: MIND_MAP`; the mindmaps context reacts to the board-created event
  (or is called through a port in the same transaction — builder's call) to create the root topic ("Central Topic")
  so a new map is never empty.
- Board deletion removes mind-map rows by cascade, as canvas rows do today.
- **Duplicating** a mind-map board copies its topics and relationships (cheap, and expected by the user even though
  whiteboard content copying is deferred to Phase 9). _Agent's call._

### Domain model (mindmaps)

`MindMap` (per board): `boardId`, `revision`, `layout` (`MAP` | `LOGIC_RIGHT` | `LOGIC_LEFT` | `ORG_DOWN` | `TREE`),
`theme` (theme id), `branchColoring` (`NONE` | `RAINBOW`), `lineStyle` (`CURVED` | `STRAIGHT` | `ELBOW`).

`Topic`: `id`, `parentId` (null only for the root and floating topics), `orderKey` (fractional index, ADR-010),
`side` (`LEFT` | `RIGHT`, used only for root children in `MAP` layout — fixed at creation so the map does not flip;
new root children go to the side with fewer descendants), `title` (plain text, multi-line, ≤ 2 000 chars),
`note` (Markdown text, ≤ 20 000 chars), `markers` (set of marker ids, at most one per marker group), `labels`
(string list), `hyperlink` (URL), `image` (asset id + display size, via the assets module port), `style` (fill, border shape, border colour, text colour, font size, bold, italic — all optional overrides of the
theme), `floatingPosition` (only for floating topics), `version`.

`Relationship`: `id`, `fromTopicId`, `toTopicId`, `label`, two control-point offsets (curve shape), arrow ends,
`version`.

`Boundary`: `id`, `parentTopicId`, contiguous child range (first/last child id), `title`, `version`.
`Summary`: `id`, `parentTopicId`, contiguous child range, `summaryTopicId` (a topic that renders beside the bracket and
can have its own children), `version`.

**Folding is per-user view state, not document content** (_agent's call_): each user's collapsed topic ids (and
last viewport) are stored server-side in `mind_map_view_states` (board, user), unversioned, outside the journal and
undo history. Viewers, commenters and archived maps can fold too. One person folding never hides a branch for others
nor conflicts with their edits. A new viewer sees the map fully expanded except deeper than level 3 on maps over 300
topics (builder may tune).

Marker groups (fixed set, icons in `@board/ui`): priority 1–9, task progress (0, 25, 50, 75, 100 %, cancelled),
flags (6 colours), stars (6 colours), people, arrows, symbols (question, idea, warning, check, cross…).

Invariants (domain, tested): exactly one root; no cycles; root cannot be deleted, moved or turned floating; deleting a
topic deletes its subtree, relationships touching it, and boundaries/summaries whose range becomes empty; a range must
be contiguous siblings; limits (10 000 topics, 1 000 relationships per map).

### Operations, persistence and concurrency

- Tables in `apps/api/prisma/schema/mindmaps.prisma`: `mind_maps`, `mind_map_topics`, `mind_map_relationships`,
  `mind_map_boundaries`, `mind_map_summaries`, `mind_map_operations` (journal, same shape as `board_operations`).
  Rows cascade from `boards`. Soft deletion like canvas elements, so undo can restore.
- Operation types (contracts, Zod): `ADD_TOPIC`, `UPDATE_TOPIC` (partial), `MOVE_TOPIC` (new parent / orderKey /
  side / floating), `DELETE_TOPIC`, `RESTORE_TOPIC`, and the add/update/delete/restore set for relationships,
  boundaries, summaries; `UPDATE_MAP` (layout, theme, colouring, line style).
- The client sends a **batch** `{ operationId, baseRevision, operations[] }`; every operation carries the expected
  `version` of what it touches. One batch = one map revision, idempotent by `operationId`.
- Conflict rule: a batch is rejected only if it touches something whose version changed since the client read it
  (same rule as ADR-009). Edits by two people to different topics both succeed.
- Structural rules (_agent's call_, no keyboard work may be silently lost):
  - Adding, moving or reordering children does **not** bump the parent's version, so two people adding children under
    the same topic both succeed. Structure is validated against current server state instead.
  - `ADD_TOPIC` / `MOVE_TOPIC` whose target parent was deleted meanwhile is **re-attached to the nearest surviving
    ancestor** (ultimately the root) by the server, deterministically, and reported back in the result.
  - A move that would create a cycle with a concurrent move is rejected for that operation only; the topic stays where
    the server has it, the rest of the batch commits.
  - Boundaries / summaries whose range is broken by a concurrent reorder are shrunk to the still-contiguous part, or
    deleted if empty (restorable by undo).
  - Only a conflicting `UPDATE_*` of the same object (version mismatch) is rejected; the user's text is shown in the
    conflict notice so it can be copied, not discarded silently.
- After each commit the response includes the operations committed since `baseRevision`, so the client catches up on
  others' changes on every save. The editor also pulls `changes?after=` when the tab regains focus. On rejection the
  client shows "This map was changed by someone else", applies remote changes and drops the conflicting local edit.
- This is the same journal the future live-collaboration step will broadcast over Socket.IO.
- API (REST, documented in `docs/API.md`): `GET /boards/:id/mindmap` (snapshot + revision),
  `POST /boards/:id/mindmap/operations`, `GET /boards/:id/mindmap/changes?after=`.

### Saving model in the editor

- Local edits apply instantly to the Zustand store (optimistic), are queued and flushed as a batch after ~500 ms of
  inactivity, on blur, and before navigation. A small status indicator shows Saved / Saving / Offline-retrying.
- Typing in a topic is one operation per committed edit (on leaving edit mode), not per keystroke.
- **Unsaved edits survive offline and tab close** (decided by the user). The pending batch queue is persisted in
  IndexedDB per map and user (durable `operationId`s), replayed on the next load or reconnect, and dropped after the
  server acknowledges it. A queue based on a stale `baseRevision` (hours away) replays normally: the conflict and
  structural rules above apply, so only same-object `UPDATE_*` conflicts surface, each in the conflict notice with the
  user's text. On load, the editor shows "N unsaved changes from your last session are being saved". Queues of a user
  who lost access are discarded with a notice. This is a deliberate, limited deviation from ADR-016 (offline deferred
  for the canvas) and is recorded in ADR-020; it is not offline-first (no opening maps that were never loaded).
- Undo/redo per user, as inverse operations (same model as the canvas, Phase 6b); typing a title is one undo step.

### Layout engine — `@board/mindmap-engine` (new pure TS package)

- Input: the topic tree with measured topic sizes (the web app measures text; the engine never touches the DOM),
  layout type, collapsed flags, summaries/boundaries. Output: topic rectangles, branch connector paths per line style,
  boundary outlines, summary brackets, relationship curves.
- Layouts: `MAP` (root centre, children split by `side`, each side a horizontal tree), `LOGIC_RIGHT/LEFT`,
  `ORG_DOWN`, `TREE` (indented, children below and right of the parent).
- Deterministic and stable: the same input gives the same output; a subtree's shape depends only on that subtree.
  Incremental recomputation (dirty subtrees) to stay within the latency target.
- Also hosts pure helpers: navigation (which topic is "up/down/left/right" of the selection in each layout),
  Markdown / indented-text import and Markdown export, search.
- Unit-tested with TDD (layout snapshots of small trees, invariants such as no overlapping siblings).

### Editor (web)

Route: the existing `/boards/$boardId` route chooses the editor by `kind`, so invitations, share links, recent and
favourites work unchanged. The dashboard "New" menu gets "Mind map"; board cards show a mind-map icon.

Screen sketch:

```
┌ ← Board name ────────────────── [Map|Outline]  Layout ▾  Theme ▾   Share  ⋯ ┐
│                                                                  ┌────────┐ │
│                 ┌ Subtopic                                       │ Format │ │
│      ┌ Main ────┤                                                │ Style  │ │
│ ( Central )─────┴ Subtopic   ⚑ ①                                 │ Markers│ │
│      └ Main ─── Subtopic 📝                                      │ Notes  │ │
│                                                                  └────────┘ │
│ [+ topic] [relationship] [boundary] [summary]        zoom 100%  Saved ✓     │
└─────────────────────────────────────────────────────────────────────────────┘
```

- Konva stage; a positioned `<textarea>` overlay for editing titles (as in the canvas editor). Pan with wheel / drag
  on empty space, ⌘/Ctrl + wheel zoom (ADR-019).
- Right panel (toggle): Format (topic style, map layout/theme/lines/colouring), Markers, Notes (Markdown editor with
  preview), Labels, Hyperlink.
- Mouse: click selects, double-click edits, drag a topic onto another to reparent or between siblings to reorder
  (drop indicator), "+" handle on hover to add a child, shift-click / drag-box multi-select.
- Notes, hyperlink, labels and markers show as icons / chips on the topic; clicking the note icon opens the note.
- Collapsed topics show a badge with the hidden descendant count.
- **Outliner view**: the same store rendered as a nested list (DOM, not Konva) with identical keyboard semantics;
  switching views keeps the selection.
- Context menu on topics (Radix, as on the canvas): add child / sibling / parent, collapse, focus, copy / cut /
  paste, markers, delete.
- **Focus (drill down)**: show only the selected branch as if it were the root; breadcrumb to go back.
- **Zen mode**: hides all chrome.
- Search (⌘/Ctrl + F) across titles, notes and labels, with next/previous and auto-expand of collapsed ancestors.
- Export: PNG (whole map, 1–3×, reusing the canvas export approach) and Markdown (headings / nested list + notes).
- Paste: indented plain text or a Markdown list becomes a subtree under the selected topic; copying a branch puts both
  internal JSON and Markdown on the clipboard.
- Read-only for VIEWER / COMMENTER and archived boards (all editing affordances hidden, keyboard navigation works).

### Keyboard (XMind-like; final map in the shortcuts dialog `?`)

| Key                            | Action                                                                                  |
| ------------------------------ | --------------------------------------------------------------------------------------- |
| Tab                            | Add child topic and start editing                                                       |
| Enter                          | Add sibling below (on root: add child) and start editing                                |
| Shift + Enter                  | Add sibling above                                                                       |
| ⌘/Ctrl + Enter                 | Insert a parent between the topic and its parent                                        |
| Any printable key / F2 / Space | Start editing (printable key replaces the title)                                        |
| Enter / Esc (while editing)    | Commit / cancel; Shift + Enter inserts a line break                                     |
| Tab (while editing)            | Commit and add a child                                                                  |
| Arrow keys                     | Move selection spatially (layout-aware)                                                 |
| Alt + ↑ / ↓                    | Move topic among siblings                                                               |
| Alt + ← / →                    | Outdent / indent (become sibling of parent / child of previous sibling)                 |
| ⌘/Ctrl + /                     | Fold / unfold branch; ⌘/Ctrl + Alt + / unfold all                                       |
| Delete / Backspace             | Delete topic (with subtree)                                                             |
| ⌘/Ctrl + Shift + Delete?       | Delete topic only, promoting children — builder may pick a non-conflicting key          |
| ⌘/Ctrl + 1…9                   | Priority marker 1–9 (0 removes)                                                         |
| ⌘/Ctrl + Shift + N             | Open note of the topic                                                                  |
| ⌘/Ctrl + L                     | Add / edit labels                                                                       |
| ⌘/Ctrl + K                     | Hyperlink                                                                               |
| ⌘/Ctrl + R                     | Relationship from the selected topic (then click target)                                |
| ⌘/Ctrl + B / Shift + B?        | Boundary / summary around selected siblings — builder picks keys not clashing with bold |
| F6 / Esc                       | Focus on branch / back                                                                  |
| ⌘/Ctrl + Shift + O             | Toggle Map / Outline view                                                               |
| ⌘/Ctrl + Z, ⌘/Ctrl + Shift + Z | Undo / redo                                                                             |
| ⌘/Ctrl + C / X / V, ⌘/Ctrl + D | Copy / cut / paste branch, duplicate                                                    |
| Home                           | Select the root and centre it                                                           |

Browser-reserved shortcuts must not be shadowed in a way that breaks the browser (the builder verifies each in Chrome,
Firefox and Safari and adjusts, documenting changes in the shortcuts dialog).

### Themes

A small set of built-in themes (at least: Default light, Dark, Minimal, Colourful/rainbow, Business) defined in
`@board/mindmap-engine` or `@board/ui` as data: per level (root, main, sub, floating) fill, border, shape, font, line
colour and width. Per-topic style overrides the theme. No custom theme editor.

## Delivery in parts

Each part ends in a working, tested state (unit, integration and E2E) and updates `IMPLEMENTATION_PLAN.md` /
`PROGRESS.md`. New phase in the plan: **Phase 8c – Mind maps**, started **now**, before 8.2, 8.3 and 8b.2 (decided by the user);
COMMENTER therefore acts as VIEWER on mind maps until comments exist.

1. **MM1 – Foundation and keyboard writing.** Board `kind`, ADR-020, mindmaps module (topics, map settings, operations,
   journal, concurrency, per-user view state), `@board/mindmap-engine` with `MAP`, `LOGIC_RIGHT`, `ORG_DOWN` layouts,
   editor with keyboard model, editing overlay, drag to reparent/reorder, folding, undo/redo, autosave with the
   IndexedDB offline queue, **outliner view** (moved here by the user), dashboard entry, read-only roles. _After MM1
   the user can already write maps from the keyboard, in the map or the outline._
2. **MM2 – Content.** Notes, markers, labels, hyperlinks, images, topic styles, Format/Markers/Notes panel, search,
   remaining layouts (`LOGIC_LEFT`, `TREE`), themes, branch colouring, line styles.
3. **MM3 – Structure.** Relationships, boundaries, summaries, floating topics.
4. **MM4 – Views and exchange.** Focus/drill down, zen mode, export PNG and Markdown, paste of indented
   text / Markdown, duplicate with content, copy/paste branches across maps.

Live co-editing is a later, separate step (reuses the journal and `collaboration` rooms).

## Calls made by the agent (please check)

- Same URL `/boards/$boardId` for both kinds; `kind` immutable.
- COMMENTER = VIEWER on mind maps until comments exist.
- Duplicating a mind map copies content (unlike whiteboards today).
- Topic titles plain text, notes in Markdown.
- Layout per map (no per-branch layout); attached topics cannot be positioned manually; only floating topics can.
- Part order MM1 → MM4 as above.
- Folding is per-user view state stored server-side; viewers can fold.
- Concurrent structural edits never discard work (re-attach to nearest surviving ancestor, cycle → that move only).

## Left to the builder

- Exact HTTP status for wrong-kind access, event vs. port for root-topic creation.
- Prisma column details, indexes, JSONB vs columns for style/markers.
- Debounce timings, text measurement approach, Konva layering and culling.
- Marker icon artwork (must be original, drawn for `@board/ui`).
- Keys marked with "?" above, after cross-browser checks.
