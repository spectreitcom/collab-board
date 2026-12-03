# Mind maps MM3 – Structure Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The XMind structural elements:

- **relationships**: labelled curved arrows between any two topics
- **boundaries**: an outline with a title around consecutive sibling branches
- **summaries**: a bracket over consecutive siblings, with a summary topic that can have its own children
- **floating topics**: free-positioned topics with their own subtrees

**Architecture:**

- New objects in the mindmaps context, each with its own version and soft delete, and the same add / update /
  delete / restore operation set.
- The layout engine reserves space for summaries and draws boundaries and relationships.
- Server-side normalisation keeps ranges valid under concurrent edits. Ranges are stored as an explicit member list
  and normalised to the longest contiguous run of current children after every structural change to that parent.

**Tech Stack:** as MM1/MM2.

**Spec:** `docs/superpowers/specs/2026-12-02-mind-maps-design.md`, part **MM3** (domain model: Relationship,
Boundary, Summary, floating topics; invariants). Read the MM1 and MM2 plans for the names extended here.

## Global Constraints

- Everything in the MM1 plan's Global Constraints applies.
- Limits: 1 000 live relationships per map; relationship label ≤ 200 chars; boundary title ≤ 200 chars; a range has
  1..500 members.
- Range rule: a boundary or summary keeps `memberIds`, which are children of `parentTopicId`.
  - After any operation that moves, deletes or restores a child of that parent, the server replaces `memberIds` with
    the **longest contiguous run** of still-live members in current sibling order. The first run wins a tie.
  - An empty run soft-deletes the range. Undo can restore it.
  - This is the spec's "shrunk to the still-contiguous part".
  - Amended by ruling S12 (final review): before the longest run is taken, a topic that became a child of the parent in
    the operation (add, insert parent, move in, restore) and sits strictly between two members joins the range;
    reorders and members leaving keep the longest-run behaviour. `normalizeRange(members, children, newcomers)`.
  - Amended by rulings S12b / S12c: first, a newcomer that now wraps a member (insert parent) or whose parent before the
    operation was a member that has left the parent (unwrap) takes that member's place.
    `normalizeRange(members, children, newcomers, { parentOf, parentBefore, membersBefore })`.
- Summary topic:
  - It is a `Topic` with `summaryId` set and `parentId = summary.parentTopicId`.
  - It is excluded from the parent's ordinary children (layout, navigation, outline order).
  - It is deleted together with its summary.
- Floating topic:
  - It is a `Topic` with `parentId: null`, `id !== boardId` and `floatingPosition { x, y }` relative to the root
    centre.
  - The root stays the only topic with `id === boardId`. `Topic.isRoot` must be `id === boardId`, never
    `parentId === null`; fix it if MM1 used the latter.
- Relationship endpoints must be live topics of the same map. Deleting a topic soft-deletes the relationships
  touching it, in the same batch result.

## Review Focus

1. **A boundary over two siblings, then one of them is dragged to another parent.** The boundary shrinks to the
   remaining sibling, or disappears when none remain. Undo of the drag brings back both the member and the boundary
   width. Tested in Task 2 (handler) and Task 5 (client history).
2. **Undoing a topic delete that took relationships with it.** The topic and its relationships come back. If the
   other endpoint was deleted meanwhile by someone else, the relationship stays gone and the rest is restored, with
   no conflict dialog. Tested in Task 2 (`RELATIONSHIP_DROPPED` resolution) and Task 5.
3. **A summary whose summary topic has a large subtree.** Siblings after the summarised range are pushed away so
   nothing overlaps. Tested in Task 3 (layout invariant with summaries).
4. **Drag a floating topic onto its own descendant, or the root onto anything.** Rejected locally, snaps back, and
   nothing is sent. Tested in Task 3 (`moveTo` returns null) and Task 5.
5. **A relationship from a topic to itself, or both endpoints inside one collapsed branch.** Self-relationships are
   rejected by the contract. When an endpoint is hidden by folding, the line goes to the nearest visible ancestor in
   a dashed style. Tested in Task 1 and Task 3.

---

### Task 1: Contracts

**Files:**

- Create: `packages/contracts/src/mindmaps/structure.ts`
- Modify: `packages/contracts/src/mindmaps/topics.ts`
- Modify: `packages/contracts/src/mindmaps/operations.ts`
- Modify: `packages/contracts/src/mindmaps/index.ts`
- Modify: `packages/contracts/src/mindmaps/mindmaps.test.ts`

**Interfaces:**

- Produces:
  - Topic fields:
    - `MindMapTopicSchema` adds `summaryId: Id|null = null` and `floatingPosition: { x: finite, y: finite } | null = null`.
    - Refinement: `floatingPosition !== null ⇔ parentId === null && id !== boardId`.
  - Relationship and range objects:
    - `MindMapRelationshipSchema { id, boardId, fromTopicId, toTopicId, label ≤ 200 = '', controls: [{dx,dy},{dx,dy}], startArrow: 'NONE'|'ARROW' = 'NONE', endArrow = 'ARROW', version, createdAt, updatedAt, deletedAt }`.
      `fromTopicId !== toTopicId`.
    - `MindMapBoundarySchema { id, boardId, parentTopicId, memberIds: Id[1..500], title ≤ 200 = '', version, … }`.
    - `MindMapSummarySchema { id, boardId, parentTopicId, memberIds, topicId, version, … }`.
  - The snapshot, operation result and committed operation add `relationships`, `boundaries` and `summaries` arrays.
  - New operations (strict; existing objects carry `expectedVersion`):
    - Relationships:
      - `ADD_RELATIONSHIP { relationshipId, payload: { fromTopicId, toTopicId, label, controls, startArrow, endArrow } }`
      - `UPDATE_RELATIONSHIP { relationshipId, expectedVersion, payload: { changes: partial of label/controls/startArrow/endArrow } }`
      - `DELETE_RELATIONSHIP` and `RESTORE_RELATIONSHIP`
    - Boundaries:
      - `ADD_BOUNDARY { boundaryId, payload: { parentTopicId, memberIds, title } }`
      - `UPDATE_BOUNDARY { changes: { title?, memberIds? } }`
      - `DELETE_BOUNDARY` and `RESTORE_BOUNDARY`
    - Summaries:
      - `ADD_SUMMARY { summaryId, payload: { parentTopicId, memberIds, topicId, title } }`: it also creates the
        summary topic.
      - `UPDATE_SUMMARY { changes: { memberIds } }`
      - `DELETE_SUMMARY`: also deletes the summary topic subtree.
      - `RESTORE_SUMMARY`: also restores the summary topic only. Its descendants are restored by their own
        `RESTORE_TOPIC`.
  - `MOVE_TOPIC.payload` adds `floatingPosition: {x,y} | null`:
    - `parentId: null` + position = detach as floating
    - a floating topic with `parentId` = attach
    - floating + new position only = reposition
  - `TopicResolutionSchema.kind` adds `RELATIONSHIP_DROPPED` and `RANGE_NORMALISED`.
    - `RANGE_NORMALISED` carries `rangeId`.
    - The schema becomes a discriminated union on `kind`, with `topicId` / `relationshipId` / `rangeId` as
      appropriate.
  - The conflict `target` enum adds `RELATIONSHIP`, `BOUNDARY` and `SUMMARY`.

- [x] **Step 1: Write failing tests:**
  - A self-relationship is rejected.
  - A topic with `floatingPosition` and a parent is rejected.
  - `ADD_BOUNDARY` with 0 members is rejected.
  - An MM2 snapshot without the new arrays parses with defaults `[]`.
  - All new operations parse.
- [x] **Step 2: Run and confirm failure.**
  - Run: `pnpm --filter @board/contracts test -- mindmaps`
- [x] **Step 3: Implement.**
- [x] **Step 4: Run and confirm pass;** then build.
- [x] **Step 5: Commit.** `git commit -m "feat(contracts): mind map relationships, boundaries, summaries, floating topics"`

### Task 2: API – domain, persistence, handler

**Files:**

- Create: `apps/api/src/modules/mindmaps/domain/relationship.ts`
- Create: `apps/api/src/modules/mindmaps/domain/topic-range.ts` (Boundary and Summary share `TopicRange`)
- Create: `apps/api/src/modules/mindmaps/domain/range-rules.ts` (+ `.spec.ts`)
- Modify: `apps/api/src/modules/mindmaps/domain/topic.ts` (`summaryId`, `floatingPosition`, `detach`, `attach`)
- Modify: `apps/api/src/modules/mindmaps/domain/repositories.ts`:
  - `RELATIONSHIP_REPOSITORY`
  - `RANGE_REPOSITORY`
  - `TOPIC_REPOSITORY.liveChildrenOrdered(boardId, parentId)`
- Modify: `apps/api/prisma/schema/mindmaps.prisma`:
  - tables `mind_map_relationships` and `mind_map_ranges` (`kind` BOUNDARY|SUMMARY, `member_ids uuid[]`, `topic_id null`, `title`)
  - topic columns `summary_id`, `floating_x`, `floating_y`
- Create: migration `mindmap_structure`
- Modify: the handler, read model, views and repositories
- Test: `apply-mindmap-operations.spec.ts`, `mindmaps.int-spec.ts`

**Interfaces:**

- Produces:
  - `normalizeRange(memberIds, orderedLiveChildIds): string[]`: the longest contiguous run, with the first run
    winning a tie.
  - Handler rules (applied in order, after the MM1 rules):
    1. After each topic operation, collect the affected parents: the old and new parent of a move, and the parent of
       a delete or restore. At the end of the batch, re-normalise every live range of those parents.
       - A changed range is saved with a version bump and gets a `RANGE_NORMALISED` resolution.
       - An empty range is soft-deleted, and so is its summary topic subtree.
    2. A `DELETE_TOPIC` soft-deletes the live relationships whose endpoint is in the deleted set. A deleted summary
       topic deletes its summary.
    3. `RESTORE_RELATIONSHIP` with a deleted endpoint is skipped with `RELATIONSHIP_DROPPED`. It never rejects the
       batch.
    4. `ADD_BOUNDARY` and `ADD_SUMMARY`: members must be live, ordinary children of `parentTopicId`. They are
       normalised on add, and an empty result → `RangeInvalidException` (RULE_VIOLATION, `RANGE_INVALID`).
    5. `MOVE_TOPIC` detach / attach:
       - The root → `RootTopicImmutableException`.
       - Attaching under one's own descendant → `MOVE_REJECTED` (same as a cycle).
       - A summary topic cannot be detached → `RULE_VIOLATION`, reason `SUMMARY_TOPIC_FIXED`.
    6. Relationship limit: 1 000 → `RelationshipLimitExceededException`.

- [x] **Step 1: Write failing tests:**
  - `range-rules.spec`:
    - `normalizeRange([a,b,c], [a,x,b,c])` gives `[b,c]`.
    - `normalizeRange([a,b], [b,a])` gives `[b,a]` (still contiguous).
    - `normalizeRange([a], [])` gives `[]`.
  - Handler:
    - `moving a boundary member to another parent shrinks the boundary (RANGE_NORMALISED)`
    - `deleting the last member deletes the boundary`
    - `deleting a topic deletes its relationships; RESTORE_RELATIONSHIP with deleted other endpoint → RELATIONSHIP_DROPPED, batch commits`
    - `ADD_SUMMARY creates summary topic with summaryId; DELETE_SUMMARY deletes the summary topic subtree`
    - `detach to floating and re-attach`
    - `root cannot be detached`
    - `stale UPDATE_BOUNDARY → conflict with current boundary`
  - Integration: a snapshot round trip for all new objects, and board-delete cascade.
- [x] **Step 2: Run and confirm failure.**
  - Run: `pnpm --filter @board/api test -- mindmaps && pnpm --filter @board/api test:integration -- mindmaps`
- [x] **Step 3: Implement.**
- [x] **Step 4: Run and confirm pass.**
- [x] **Step 5: Commit.** `git commit -m "feat(mindmaps): relationships, boundaries, summaries, floating topics"`

### Task 3: Engine – layout and edits for structure

**Files:**

- Modify: `packages/mindmap-engine/src/types.ts`
- Modify: `packages/mindmap-engine/src/tree.ts`
- Modify: `packages/mindmap-engine/src/layout/*`
- Modify: `packages/mindmap-engine/src/structure.ts`
- Modify: `packages/mindmap-engine/src/navigation.ts`
- Create: `packages/mindmap-engine/src/layout/relationships.ts`
- Create: `packages/mindmap-engine/src/layout/ranges.ts`
- Tests next to each file

**Interfaces:**

- Produces:
  - Tree input:
    - `buildTree(nodes, rootId, extras: { ranges: Array<{ id; kind; parentTopicId; memberIds; topicId? }> })`
    - `TopicNode` adds `summaryId` and `floatingPosition`.
    - Ordinary children exclude summary topics.
    - Floating topics are extra roots of their own subtrees.
  - Layout:
    - Summaries: the extent of a summarised span along the stacking axis is
      `max(Σ member extents, summary subtree extent)`. The summary topic is placed beyond the bracket at
      `bracketGap = 24` past the widest member, centred on the span.
    - Floating subtrees use `LOGIC_RIGHT` from `floatingPosition` (in `ORG_DOWN`, `ORG_DOWN`).
    - `MindMapLayoutResult` adds:
      - `boundaries: Array<{ id; rect; titleAnchor }>`: the union of member subtree boxes plus `padding 8`, rounded
        corners.
      - `summaries: Array<{ id; bracket: number[] }>`
      - `relationships: Array<{ id; points: [x1,y1,c1x,c1y,c2x,c2y,x2,y2]; labelAt: {x,y}; dashed: boolean }>`
    - Relationships go from the nearest edge midpoint of each box, with control points at the endpoints plus
      `controls`. If an endpoint is hidden by folding, its nearest visible ancestor is used and `dashed: true`.
  - Structure edits:
    - `addBoundary(tree, selection, newId)` and `addSummary(tree, selection, newId, newTopicId)`: the selection must
      be siblings of one parent; the edit expands to their min..max span. Otherwise they return `null`.
    - `detach(tree, id, position)` and `attach(tree, id, parentId, index)`.
    - `moveTo` returns `null` for root, cycle or summary-topic moves.
    - `TreeEdit` adds `ranges?` and `relationships?` add/remove lists.
  - Navigation: from a member, `right` (or the outward direction) enters the summary topic when on the last member.
    Floating topics are reachable with `Mod+Arrow` from the root (nearest in that direction).

- [x] **Step 1: Write failing tests:**
  - Invariants with summaries (no overlap, including the summary subtree) and with boundaries (each boundary rect
    contains all member subtree boxes).
  - The relationship path for a collapsed endpoint is `dashed` and targets the ancestor.
  - `addSummary` on non-siblings gives `null`.
  - `moveTo(root)` gives `null`.
  - A floating subtree never overlaps the main tree when its position is far away. An overlapping position is left as
    is: this is the user's choice, and there is no test for overlap.
- [x] **Step 2: Run and confirm failure.**
  - Run: `pnpm --filter @board/mindmap-engine test`
- [x] **Step 3: Implement.**
- [x] **Step 4: Run and confirm pass;** then build.
- [x] **Step 5: Commit.** `git commit -m "feat(mindmap-engine): summaries, boundaries, relationships, floating"`

### Task 4: Web – sync and store for new objects

**Files:**

- Modify: `apps/web/src/features/mindmaps/stores/mindmap-store.ts` (`relationships`, `boundaries`, `summaries` records)
- Modify: `apps/web/src/features/mindmaps/sync/topic-diff.ts`
- Create: `apps/web/src/features/mindmaps/sync/structure-diff.ts`
- Modify: `apps/web/src/features/mindmaps/sync/mindmap-sync.ts`
- Modify: `apps/web/src/features/mindmaps/sync/offline-queue.ts` (dirty records per object kind)
- Modify: `apps/web/src/features/mindmaps/history/mindmap-history.ts`
- Tests next to each file

**Interfaces:**

- Produces:
  - Diff functions: `diffRelationship`, `diffBoundary` and `diffSummary`, with the same shape as `diffTopic`
    (tombstone → `RESTORE_*`).
  - Batch ordering in `MindMapSync`:
    1. Topic adds and restores, parent-first.
    2. Range adds and restores.
    3. Relationship adds and restores.
    4. Updates.
    5. Deletes: relationships, then ranges, then topics (topmost only).
  - Summary topics are not sent as `ADD_TOPIC`: `ADD_SUMMARY` creates them. The diff skips topics whose `summaryId`
    belongs to a summary being added in the same batch.
  - Resolutions: `RANGE_NORMALISED` and `RELATIONSHIP_DROPPED` are applied silently from the result objects.

- [x] **Step 1: Write failing tests:**
  - `undo of a delete restores topic then relationship in one batch, in that order`
  - `ADD_SUMMARY batch contains no ADD_TOPIC for the summary topic`
  - `offline queue round-trips dirty relationships`
- [x] **Step 2: Run and confirm failure.**
  - Run: `pnpm --filter @board/web test -- mindmaps`
- [x] **Step 3: Implement.**
- [x] **Step 4: Run and confirm pass.**
- [x] **Step 5: Commit.** `git commit -m "feat(web): sync relationships, boundaries, summaries"`

### Task 5: Web – rendering and interaction; E2E; docs

**Files:**

- Create: `apps/web/src/features/mindmaps/components/{relationship-layer,boundary-layer,summary-layer}.tsx`
- Modify: `apps/web/src/features/mindmaps/components/map-view.tsx`
- Modify: `apps/web/src/features/mindmaps/components/topic-node.tsx`
- Modify: `apps/web/src/features/mindmaps/components/outline-view.tsx`
- Modify: `apps/web/src/features/mindmaps/components/topic-context-menu.tsx`
- Modify: `apps/web/src/features/mindmaps/components/mindmap-toolbar.tsx` (bottom tools: `Relationship`, `Boundary`, `Summary`)
- Modify: `apps/web/src/features/mindmaps/hooks/mindmap-shortcuts.ts` (+ test)
- Modify: `apps/web/e2e/stack/mindmap.spec.ts`
- Modify: `docs/API.md`, `docs/DATABASE.md`, `docs/DOMAIN_MODEL.md`, `docs/IMPLEMENTATION_PLAN.md` (tick MM3),
  `docs/PROGRESS.md`

**Interfaces:**

- Behaviour:
  - Relationships:
    - Mod+R, or the toolbar, starts relationship mode from the primary selection. The next click on a topic creates
      it; Esc cancels.
    - Selecting a relationship shows two control handles (dragging them updates `controls`) and a label editor
      (double-click). Delete removes it.
  - Boundaries and summaries:
    - Boundary is `Mod+Shift+B` and Summary is `Mod+]`. Check both for browser clashes as in MM2 Task 5.
    - A summary creates the summary topic and starts editing it.
    - Boundary titles are edited by double-click.
  - Floating topics:
    - Double-click on empty canvas creates a floating topic at the pointer and starts editing.
    - Dragging a topic to empty space more than 80 px from every box detaches it. The drop indicator says
      `Detach as floating topic`.
    - Dragging a floating topic onto a topic attaches it.
  - Outline: floating topics are listed after the main tree under a `Floating topics` heading. Summary topics appear
    after their last member, prefixed `Σ`. Relationships and boundaries are not shown.
  - Read-only users see everything and can select and follow, but not change.

- [x] **Step 1: Write failing tests:**
  - Shortcut tests (Mod+R, Mod+Shift+B, Mod+]).
  - E2E:
    - Create a relationship between two topics, label it, reload; it is still there.
    - Boundary over two siblings; drag one sibling away; the boundary covers only the other.
    - Summary topic with a child.
    - Double-click creates a floating topic; drag it onto the root, and it becomes a child.
- [x] **Step 2: Run and confirm failure.**
- [x] **Step 3: Implement**, plus docs (Polish notes in the plan and progress files).
- [x] **Step 4: Run the full check.**
  - Run: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm test:integration`,
    then the stack E2E.
  - Expected: PASS.
- [x] **Step 5: Commit.** `git commit -m "feat(web): mind map relationships, boundaries, summaries, floating topics; docs: MM3"`
