# Mind maps MM4 – Views and exchange Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Focus on a branch (drill down), zen mode, PNG and Markdown export, pasting indented text or Markdown as a
subtree, copy/paste of branches within and across maps, and duplicating a mind-map board with its content.

**Architecture:**

- Mostly web-side and engine-side. The engine gains pure Markdown import/export and branch (de)serialisation.
- Board duplication copies content **synchronously in the duplicate transaction** through a new application port:
  the boards module owns a `BoardContentCopier` registry and mindmaps registers a copier. This is not an outbox
  handler: with the outbox, a freshly duplicated map could open (and be edited) before its content arrived. The same
  port will serve whiteboard content copying in Phase 9.

**Tech Stack:** as MM1–MM3. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-02-mind-maps-design.md`, part **MM4** (Editor: Focus, Zen, Export, Paste;
"Duplicating a mind-map board copies its topics and relationships"). Read the MM1–MM3 plans for the names used here.

## Global Constraints

- Everything in the MM1 plan's Global Constraints applies.
- A paste creates at most 2 000 topics, and never more than the remaining map capacity (10 000 minus live topics).
  Beyond either limit nothing is pasted and the notice reads
  `"Too many topics to paste (N). The limit is M."`.
- Clipboard: the mind-map MIME type is `web application/x-board-mindmap`, with JSON
  `{ format: 'board-mindmap', version: 1, … }`. `text/plain` always gets the Markdown of the copied branches.
  Whiteboard clipboard JSON (`web application/x-board-elements`) is ignored by the mind-map editor, which falls back
  to `text/plain`.
- Exports run fully on the client, with nothing uploaded. PNG uses `MAX_EXPORT_SIDE = 8192` with downscaling, as on
  the canvas.
- Focus and zen are per-tab UI state. They are never saved and never undoable.
- Shortcuts:
  - The spec's F6 for Focus clashes with browser address-bar focus. The proposals are **Focus `Mod+Shift+F`** and
    **Zen `Mod+Shift+.`**, with Esc leaving focus or zen when not editing or searching.
  - Verify both in Chrome, Firefox and Safari. Adjust them if needed and record the final keys in the shortcuts
    dialog and `PROGRESS.md`.

## Review Focus

1. **Pasting a 500-line text copied from a document.** Mixed tabs and spaces, blank lines, bullets `-`, `*`, `•`,
   `1.`, and a first line indented deeper than the next must give a sensible tree, with nothing silently dropped.
   Rules:
   - Blank lines are skipped.
   - An over-indented line becomes a child of the previous line.
   - Tabs count as one level.
   - The space unit is the smallest non-zero indent.
     Tested in Task 1 (`markdown-import.test.ts`).
2. **Copy a branch from map A, paste into map B (another tab).** It arrives with fresh ids, its internal
   relationships and ranges, and no relationship pointing outside the branch. Pasting it twice gives two independent
   copies. Tested in Task 1 (`branch-clipboard.test.ts`) and Task 4.
3. **Exporting a map of 2 000 topics with images.** The PNG either succeeds or reports `downscaled`. It never
   produces an empty image while images are still loading: the export waits for image load or uses the
   missing-image placeholder. Tested in Task 3.
4. **Duplicating a mind map while someone edits the source.** The copy is a consistent snapshot of one revision. The
   copy's root id is the new board id, and the source's root title and children carry over. Tested in Task 2
   (integration).
5. **Markdown export of titles with Markdown special characters** (`#`, `*`, `_`, `` ` ``, leading `1.`). They are
   escaped, so re-importing the exported Markdown gives the same titles. Tested in Task 1 (round-trip property test).

---

### Task 1: Engine – Markdown import/export and branch clipboard

**Files:**

- Create: `packages/mindmap-engine/src/markdown-export.ts` (+ `.test.ts`)
- Create: `packages/mindmap-engine/src/markdown-import.ts` (+ `.test.ts`)
- Create: `packages/mindmap-engine/src/branch-clipboard.ts` (+ `.test.ts`)
- Modify: `packages/mindmap-engine/src/index.ts`

**Interfaces:**

- Produces:
  - `exportMarkdown(input: { topics; relationships; rootId; collapsedIncluded: true }): string`:
    - Depth 0 is `# title` and depths 1–2 are `##` / `###`. Deeper levels are nested `- ` list items (2-space
      indent).
    - A non-empty note follows its topic as a blockquote (`> ` per line).
    - Labels are appended as `` `label` `` chips. A hyperlink turns the title into `[title](url)`.
    - Floating topics come after the main tree under `## Floating topics`. Summary topics follow their last member,
      prefixed `Σ `.
    - Markdown special characters in titles are backslash-escaped.
  - `importOutline(text: string): ImportedNode[]`, where `ImportedNode { title; note?: string; children: ImportedNode[] }`.
    - Accepted structure: Markdown headings (`#` level = depth), list items (`-`, `*`, `+`, `•`, `1.`, `1)`) and
      plain indented lines.
    - Indent rules as in Review Focus 1.
    - A blockquote directly after an item becomes its note.
    - Escapes are unescaped.
    - Multiple top-level nodes are allowed.
  - `serializeBranches(state, ids): BranchClipboard`:
    - It takes the topmost selected ids with their subtrees, internal relationships (both endpoints inside) and
      ranges whose members are all inside.
    - `BranchClipboard = { format: 'board-mindmap'; version: 1; roots: string[]; topics; relationships; boundaries; summaries }`.
  - `instantiateBranches(clip, target: { parentId; afterOrderKey: string|null; beforeOrderKey: string|null; side }, newId): TreeEdit`:
    - All ids are remapped.
    - Roots get order keys between the target neighbours (`keysBetween`).
    - It rejects (returns `null`) a clipboard whose `format` / `version` does not match.
  - `importedToEdit(nodes, target, newId): TreeEdit` turns imported text into the same edit shape.

- [ ] **Step 1: Write failing tests:**
  - Export of a fixture map gives an exact expected string, including the note, labels, link, floating section and
    summary.
  - Import examples:
    - tabs
    - 2-space and 4-space indent
    - mixed bullets
    - blank lines
    - a first line indented deeper
    - `•` bullets from Word or Docs
    - headings mixed with lists
  - The round trip `importOutline(exportMarkdown(map))` gives the same titles and hierarchy (property test with
    random titles containing `#*_\`1.`, 200 runs; use a seeded generator, no new dependency).
  - `serializeBranches` drops a relationship to an outside topic.
  - `instantiateBranches` twice gives disjoint ids.
- [ ] **Step 2: Run and confirm failure.**
  - Run: `pnpm --filter @board/mindmap-engine test`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and confirm pass;** then build.
- [ ] **Step 5: Commit.** `git commit -m "feat(mindmap-engine): markdown import/export and branch clipboard"`

### Task 2: API – duplicate copies mind-map content

**Files:**

- Modify: `apps/api/src/shared/application/module-ports.ts`
- Modify: `apps/api/src/modules/boards/application/commands.ts` (`DuplicateBoardHandler`)
- Create: `apps/api/src/modules/boards/application/content-copiers.ts` (registry implementation)
- Modify: `apps/api/src/modules/boards/boards.module.ts`
- Create: `apps/api/src/modules/mindmaps/application/copy-mindmap-content.ts`
- Modify: `apps/api/src/modules/mindmaps/mindmaps.module.ts`
- Modify: `apps/api/src/modules/mindmaps/domain/repositories.ts` + Prisma implementation (`copyMap`)
- Test: `apps/api/src/modules/mindmaps/application/copy-mindmap-content.spec.ts`, `apps/api/test/mindmaps.int-spec.ts`

**Interfaces:**

- Produces:
  - The port and registry:
    - `BOARD_CONTENT_COPIERS = Symbol('BoardContentCopiers')`.
    - `BoardContentCopier { readonly kind: 'WHITEBOARD' | 'MIND_MAP'; copy(input: { sourceBoardId; targetBoardId; actorId; now: Date }): Promise<void> }`.
    - `BoardContentCopierRegistry { register(copier); copierFor(kind): BoardContentCopier | null }`.
    - The registry is provided and exported by `BoardsModule`.
  - `DuplicateBoardHandler`: inside the existing `tx.run`, after saving the copy, it calls
    `registry.copierFor(board.kind)?.copy(...)`. No copier means no content copy (whiteboards today, unchanged).
  - `CopyMindMapContent implements BoardContentCopier` (`kind = 'MIND_MAP'`) registers in `onModuleInit`. It:
    1. Locks the **source** map (`maps.lock(sourceBoardId)`, which also serialises against concurrent edits of the
       source).
    2. Reads all live topics, relationships and ranges.
    3. Remaps every id, with the source root becoming `targetBoardId`.
    4. Inserts them with version 1, `createdBy = actorId`.
    5. Creates the target map row at revision 1, with the same settings, and appends one journal entry of type
       `COPY` (payload `{ sourceBoardId, sourceRevision }`).
  - It does not copy view states (folding is personal) or the source journal.

- [ ] **Step 1: Write failing tests:**
  - Unit (in-memory fakes): `copies tree with remapped ids, root id = target board id, relationships and ranges remapped, summary topics keep summaryId mapping`.
  - Integration:
    - `POST /boards/:id/duplicate` on a mind map gives a snapshot of the copy with the same titles and structure,
      `revision: '1'`, and different ids except that the root id equals the copy's id.
    - Duplicating a whiteboard behaves as before.
    - The source edited in parallel (`Promise.all` of duplicate + batch) gives a copy that equals either the
      pre-batch or the post-batch state, never a mix.
- [ ] **Step 2: Run and confirm failure.**
  - Run: `pnpm --filter @board/api test -- copy-mindmap && pnpm --filter @board/api test:integration -- mindmaps boards`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and confirm pass.**
- [ ] **Step 5: Commit.** `git commit -m "feat(mindmaps): duplicate copies mind map content"`

### Task 3: Web – PNG and Markdown export

**Files:**

- Create: `apps/web/src/features/mindmaps/export/export-mindmap-png.tsx` (+ `.test.ts`)
- Create: `apps/web/src/features/mindmaps/export/export-markdown.ts`
- Create: `apps/web/src/features/mindmaps/components/export-dialog.tsx`
- Modify: move `downloadBlob` and `exportFileName` from `features/canvas/export/export-png.tsx` into a shared web
  module (`apps/web/src/lib/download.ts`, or the existing shared folder if there is one). Canvas re-imports them, so
  there is no duplication.
- Modify: `mindmap-toolbar.tsx` (an `Export` item in the `⋯` menu)

**Interfaces:**

- Produces:
  - PNG export:
    - `MindMapPngOptions { scope: 'map' | 'branch'; scale: 1|2|3; transparent: boolean; expandAll: boolean }`.
    - `exportMindMapPng(options): Promise<{ blob; width; height; downscaled } | null>`.
    - It renders the layout offscreen with the same node components. It waits (≤ 10 s) for all topic images and
      uses the missing-image placeholder for any that fail.
    - `scope: 'branch'` is the primary selection's subtree, including its relationships and ranges.
  - Markdown export: `exportMindMapMarkdown(scope)`, a `.md` download via `exportMarkdown`.
  - The dialog offers format (PNG / Markdown), scope, scale, transparent background and
    `Include collapsed branches`. It is available to viewers too.

- [ ] **Step 1: Write failing tests:**
  - With a stubbed image loader that never resolves, the export finishes after the timeout using placeholders.
  - A map whose bounds × scale exceed 8 192 gives `downscaled: true`.
  - `scope: 'branch'` bounds are smaller than the map's.
- [ ] **Step 2: Run and confirm failure.**
  - Run: `pnpm --filter @board/web test -- export-mindmap`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and confirm pass.** Also run `pnpm --filter @board/web test -- export-png` (the canvas export
      still passes after the helper move).
- [ ] **Step 5: Commit.** `git commit -m "feat(web): mind map PNG and Markdown export"`

### Task 4: Web – clipboard (copy, cut, paste, duplicate) and text paste

**Files:**

- Create: `apps/web/src/features/mindmaps/model/mindmap-clipboard.ts` (+ `.test.ts`)
- Modify: `apps/web/src/features/mindmaps/hooks/use-mindmap-keyboard.ts`
- Modify: `apps/web/src/features/mindmaps/hooks/mindmap-shortcuts.ts` (+ test: Mod+C / X / V / D)
- Modify: `apps/web/src/features/mindmaps/components/topic-context-menu.tsx`

**Interfaces:**

- Consumes: Task 1 functions; the store's `applyEdit`.
- Produces:
  - `writeBranches(data: DataTransfer, state, ids)`: sets the mind-map MIME type (JSON) and `text/plain`
    (Markdown).
  - `readPaste(data: DataTransfer, state, target): TreeEdit | { error: string } | null`, in priority order:
    1. Mind-map JSON gives `instantiateBranches`.
    2. Otherwise `text/plain` gives `importOutline`, then `importedToEdit`.
    3. Images or files give `null`; image paste is out of scope.
  - Paste target: the primary selection becomes the parent, and the pasted roots are appended last. With nothing
    selected, the root is the parent.
  - Single-line text pasted while **not** editing creates one child topic. While editing, the browser's native
    paste into the textarea is left alone.
  - Cut = copy + `removeTopics`. Duplicate (Mod+D) = serialise + instantiate right after the original among its
    siblings.
  - Each paste, cut or duplicate is one undo step. The limit from Global Constraints gives `{ error }`, shown as a
    notice.

- [ ] **Step 1: Write failing tests:**
  - Pasting the JSON of map A into map B's state gives new ids, with roots under the selected topic.
  - Pasting 2 001 lines gives an error and changes nothing.
  - Pasting whiteboard JSON with a `text/plain` fallback uses the text.
  - Mod+V while editing gives `null` (native paste).
  - Undo after a paste removes all pasted topics.
- [ ] **Step 2: Run and confirm failure.**
  - Run: `pnpm --filter @board/web test -- mindmap-clipboard mindmap-shortcuts`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and confirm pass.**
- [ ] **Step 5: Commit.** `git commit -m "feat(web): mind map clipboard and outline paste"`

### Task 5: Web – focus (drill down) and zen mode; E2E; docs

**Files:**

- Modify: `apps/web/src/features/mindmaps/stores/mindmap-store.ts` (`focusId: string | null`, `zen: boolean`, not
  in history)
- Modify: `apps/web/src/features/mindmaps/model/use-layout.ts`
- Create: `apps/web/src/features/mindmaps/components/focus-breadcrumb.tsx`
- Modify: `map-view.tsx`, `outline-view.tsx`, `mindmap-editor.tsx`
- Modify: `apps/web/src/features/mindmaps/hooks/mindmap-shortcuts.ts` (+ test)
- Modify: the shortcuts dialog for mind maps: list **all** MM1–MM4 keys. Create it if MM1 did not; reuse the
  canvas dialog component if it accepts a list.
- Modify: `apps/web/e2e/stack/mindmap.spec.ts`
- Modify: `docs/API.md` (duplicate note), `docs/adr/ADR-020-mind-maps.md` (content copier port, focus key change),
  `docs/IMPLEMENTATION_PLAN.md` (tick MM4, Phase 8c done, update "Następny krok"), `docs/PROGRESS.md`

**Interfaces:**

- Produces:
  - Focus:
    - `enterFocus(id)` and `exitFocus()`. The layout treats `focusId` as the root: its ancestors and other branches
      are hidden, while relationships to hidden topics are dashed to the focus root.
    - The breadcrumb shows the path root → … → focus, and each crumb is clickable.
    - Creating a sibling of the focus root is disabled while focused (Enter adds a child instead, as on the root).
    - The outline view honours focus.
  - Zen: hides the toolbar, side panel and breadcrumb. A small `Exit zen` button appears on mouse move to the top
    edge. Esc exits.
  - Shortcuts: `enterFocus` / `exitFocus` and `toggleZen`, with the keys from Global Constraints.

- [ ] **Step 1: Write failing tests:**
  - Shortcut tests.
  - Store: entering focus does not change `canUndo`.
  - Enter on the focus root gives `addChild`.
  - E2E:
    - Paste a 3-level indented text and verify the outline.
    - Copy a branch, open a second map and paste it there.
    - Duplicate a mind map from the dashboard; the copy has the same topics.
    - Export Markdown downloads a file containing `# Central Topic`.
    - Focus on a branch shows the breadcrumb; Esc returns.
- [ ] **Step 2: Run and confirm failure.**
- [ ] **Step 3: Implement**, plus docs (Polish notes in the plan and progress files; English ADR and API).
- [ ] **Step 4: Run the full check.**
  - Run: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm test:integration`,
    then the stack E2E as in MM1 Task 13.
  - Expected: PASS. Run the section 39 Definition of Done review and record the result in `PROGRESS.md`.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): mind map focus and zen; docs: phase 8c done"`
