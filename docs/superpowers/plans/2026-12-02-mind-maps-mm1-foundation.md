# Mind maps MM1 – Foundation and keyboard writing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mind maps as a new board kind. The user can create one from the dashboard and write it entirely from the
keyboard, in a map view (three automatic layouts) or an outline view. Saving is automatic, folding is per user, undo
works, and unsaved work survives going offline and closing the tab.

**Architecture:**

- `Board` gets an immutable `kind`. A new NestJS module `mindmaps` (domain / application / infrastructure /
  presentation) owns the topic tree, the map settings, the operation journal and per-user view state. It authorizes
  through the shared `BoardDirectory` port.
- A new pure TS package `@board/mindmap-engine` computes layouts, spatial navigation and tree edits.
- The web feature `features/mindmaps` holds Zustand state, a diff-based sync mirroring `CanvasSync`, an IndexedDB
  queue, Konva rendering and a DOM outline.

**Tech Stack:** NestJS 12 + `@nestjs/cqrs`, Prisma 7.10.1 (PostgreSQL), Zod 4.6.7, TanStack Start / Query, Zustand +
immer, Konva 10.12 / react-konva 19.3.2, Vitest 5.1.2, Jest (API), Playwright, `fractional-indexing` 4.0.0.

**Spec:** `docs/superpowers/specs/2026-12-02-mind-maps-design.md` (read it first; this plan implements part **MM1**).

## Global Constraints

- Node ≥ 24.15, pnpm 10.22, TypeScript 6.0.3. Pin exact versions of every new dependency, after checking `engines`
  and peer dependencies.
- Domain layer: no NestJS, Prisma or HTTP imports. Writes go through commands, reads through queries. Modules talk
  through ports and events only.
- Shared packages are ESM. Relative imports use `.js` extensions. `src/index.ts` uses explicit named re-exports.
- Errors are `DomainException` subclasses (`category` + `reason`). Never expose Prisma rows or entities; map to
  `@board/contracts` types.
- UI copy is in English. ADRs and technical docs in English. `IMPLEMENTATION_PLAN.md` / `PROGRESS.md` notes in Polish.
- Limits (spec): 10 000 live topics per map; title ≤ 2 000 chars; batch ≤ 200 operations.
- Root topic id **equals the board id**. The root has `parentId: null`, can be renamed, and cannot be moved or deleted.
- Folding is per-user view state. It is never an operation, never in the journal, never in undo.
- Concurrency rules (spec "Structural rules"):
  - Adding, moving or reordering children does not bump the parent's version.
  - A deleted target parent re-attaches the topic to the nearest live ancestor.
  - A cycle rejects only that move.
  - Only a version mismatch on the same object rejects the batch.
- Latency target: < 16 ms per local edit on a 2 000-topic map.
- Every step that touches the API ends with `pnpm --filter @board/api test`. Every web step ends with
  `pnpm --filter @board/web test`. Every task ends with `pnpm lint && pnpm typecheck`.

## Review Focus

1. **Polish characters start editing.** With a topic selected, typing `ą`, `ś` or `ż` (macOS Option, or Windows AltGr
   which reports `ctrlKey && altKey`) starts editing with that exact character. It is never read as a Ctrl/Alt
   shortcut. An IME `Dead` / `Process` key opens the editor without inserting garbage. Tested in Task 9
   (`resolveMindMapShortcut`).
2. **Writing faster than the network.** Typing a title, Tab, typing, Enter … 20 times quickly, while the server is
   slow or offline, keeps every topic, in order, with the right parents. Nothing is lost when one batch is in flight
   while the next edits happen. Tested in Task 10 (sync, fake slow API) and Task 13 (E2E with a throttled route).
3. **A parent deleted by someone else while my children are still queued.** The children appear under the nearest
   surviving ancestor after the save, with no error dialog. Tested in Task 5 (handler) and Task 10 (client applies
   authoritative topics).
4. **Reload or tab close with unsaved edits.** Reopening shows the edits and saves them. Two tabs on the same map
   never replay each other's queue twice. Tested in Task 10 (IndexedDB queue with `navigator.locks`) and Task 13.
5. **Long, multi-line and empty titles.** A 2 000-character title, one with 30 line breaks, an emoji title and an
   empty title all lay out without overlap. Empty titles render the placeholder `Topic`, which is never stored.
   Tested in Task 7 (layout invariants) and Task 11 (measurement).

---

## File structure

```
packages/contracts/src/enums/board.ts                      + BoardKindSchema
packages/contracts/src/enums/mindmap.ts                    new: MindMapLayout, TopicSide
packages/contracts/src/boards/index.ts                     + kind on Board / CreateBoardRequest
packages/contracts/src/mindmaps/{topics,operations,view-state,index}.ts   new
apps/api/prisma/schema/boards.prisma                       + BoardKind enum, Board.kind
apps/api/prisma/schema/mindmaps.prisma                     new
apps/api/src/modules/boards/...                            kind through domain, repo, DTO, directory, duplicate
apps/api/src/modules/canvas/application/canvas-access.ts   reject non-whiteboard
apps/api/src/modules/mindmaps/{domain,application,infrastructure,presentation}/, mindmaps.module.ts   new
apps/api/test/mindmaps.int-spec.ts                         new
packages/mindmap-engine/                                   new package (layout, navigation, structure, ordering)
packages/api-client/src/endpoints.ts                       + createMindMapsApi
apps/web/src/features/mindmaps/{stores,sync,history,hooks,model,components}/   new
apps/web/src/routes/_authenticated/boards/$boardId/index.tsx   choose editor by kind
apps/web/src/features/boards/components/{create-board-dialog,board-card}.tsx   kind
apps/web/e2e/stack/mindmap.spec.ts                         new
docs/adr/ADR-020-mind-maps.md, docs/API.md, docs/DATABASE.md, docs/DOMAIN_MODEL.md, docs/IMPLEMENTATION_PLAN.md, docs/PROGRESS.md
```

---

### Task 1: Board kind in contracts, boards and canvas

**Files:**

- Modify: `packages/contracts/src/enums/board.ts`
- Modify: `packages/contracts/src/boards/index.ts`
- Modify: `packages/contracts/src/boards/boards.test.ts`
- Modify: `apps/api/prisma/schema/boards.prisma`
- Create: migration `apps/api/prisma/migrations/<ts>_board_kind/` via `pnpm --filter @board/api exec prisma migrate dev --name board_kind`
- Modify: `apps/api/src/modules/boards/domain/board.ts`
- Modify: `apps/api/src/modules/boards/domain/board.events.ts`
- Modify: `apps/api/src/modules/boards/domain/board.spec.ts`
- Modify: `apps/api/src/modules/boards/application/commands.ts`
- Modify: `apps/api/src/modules/boards/application/board-directory.ts`
- Modify: `apps/api/src/modules/boards/application/views.ts`
- Modify: `apps/api/src/modules/boards/infrastructure/prisma-board.repository.ts`
- Modify: `apps/api/src/modules/boards/infrastructure/prisma-board.read-model.ts`
- Modify: `apps/api/src/modules/boards/presentation/dto/boards.dto.ts`
- Modify: `apps/api/src/modules/boards/presentation/boards.controller.ts`
- Modify: `apps/api/src/shared/application/module-ports.ts`
- Modify: `apps/api/src/modules/canvas/application/canvas-access.ts`
- Modify: `apps/api/src/modules/canvas/domain/canvas.exceptions.ts`
- Test: `apps/api/test/canvas.int-spec.ts` (new case)
- Test: `apps/api/test/boards.int-spec.ts` (or the existing boards int-spec; new cases)

**Interfaces:**

- Produces:
  - `BoardKindSchema = z.enum(['WHITEBOARD', 'MIND_MAP'])`, `type BoardKind`, `const BoardKind`.
  - `Board.kind: BoardKind` in the contract.
  - `CreateBoardRequestSchema.kind` is `BoardKindSchema.default('WHITEBOARD')`.
  - `BoardAccessSummary.kind: 'WHITEBOARD' | 'MIND_MAP'`.
  - Domain: `Board.create({..., kind})` and the `board.kind` getter. `duplicate()` keeps `kind`.
  - `BoardCreated` and `BoardDuplicated` carry `kind` in their integration payload.
  - `CanvasWrongBoardKindException` (`category: 'CONFLICT'`, `reason: 'WRONG_BOARD_KIND'`).

- [ ] **Step 1: Write failing tests**
  - Contracts: `CreateBoardRequestSchema.parse({ name: 'A' }).kind === 'WHITEBOARD'`. `BoardSchema` rejects a
    missing `kind`.
  - Domain spec: `Board.create({...base, kind: 'MIND_MAP'}).kind === 'MIND_MAP'`. `duplicate()` of it is a
    `MIND_MAP`.
  - Integration:
    - `POST /workspaces/:id/boards {name, kind:'MIND_MAP'}` → 201 with `kind: 'MIND_MAP'`.
    - The list returns `kind`.
    - Duplicate keeps `kind`.
    - `GET /boards/:id/canvas` and `POST /boards/:id/operations` on a mind map → 409 with
      `code: 'WRONG_BOARD_KIND'` (use `errorOf(res)`).
    - An invalid kind → 400.
- [ ] **Step 2: Run them and confirm they fail.**
  - Run: `pnpm --filter @board/contracts test && pnpm --filter @board/api test -- board.spec && pnpm --filter @board/api test:integration -- canvas boards`
  - Expected: FAIL on the missing `kind`.
- [ ] **Step 3: Implement.**
  - Prisma: add `enum BoardKind { WHITEBOARD MIND_MAP @@map("board_kind") }` and
    `kind BoardKind @default(WHITEBOARD)`.
  - DTO: `@IsOptional() @IsIn(['WHITEBOARD','MIND_MAP']) kind?`.
  - Thread `kind` through `CreateBoardCommand` (new last constructor parameter), `BoardView`, the read model and
    `BoardAccessDirectory.access`.
  - `CanvasAccess.requireViewable` throws `CanvasWrongBoardKindException` when `access.kind !== 'WHITEBOARD'`, after
    the view check so there is no existence leak.
- [ ] **Step 4: Run tests and confirm they pass.** Run the same commands. Expected: PASS. Then run
      `pnpm --filter @board/web typecheck`: it fails wherever web code builds `Board` fixtures; add `kind: 'WHITEBOARD'`
      to those fixtures until it passes.
- [ ] **Step 5: Commit.** `git commit -m "feat(boards): board kind (whiteboard / mind map)"`

### Task 2: Mind-map contracts

**Files:**

- Create: `packages/contracts/src/enums/mindmap.ts` (and re-export it from `enums/index.ts`)
- Create: `packages/contracts/src/mindmaps/topics.ts`
- Create: `packages/contracts/src/mindmaps/operations.ts`
- Create: `packages/contracts/src/mindmaps/view-state.ts`
- Create: `packages/contracts/src/mindmaps/index.ts`
- Create: `packages/contracts/src/mindmaps/mindmaps.test.ts`
- Modify: `packages/contracts/src/index.ts`

**Interfaces:**

- Produces (exact names; later parts extend these schemas):
  - Enums and limits:
    - `MindMapLayoutSchema = z.enum(['MAP','LOGIC_RIGHT','ORG_DOWN'])`. MM2 adds `LOGIC_LEFT` and `TREE`.
    - `TopicSideSchema = z.enum(['LEFT','RIGHT'])`.
    - `TOPIC_TITLE_MAX_LENGTH = 2000`, `MAX_TOPICS_PER_MAP = 10000`, `MAX_MINDMAP_OPERATIONS_PER_BATCH = 200`.
  - Snapshot types:
    - `MindMapTopicSchema` fields: `id, boardId, parentId: Id|null, orderKey: OrderKeySchema,
side: TopicSide|null, title: string ≤ 2000, version: int ≥ 1, createdBy, updatedBy,
createdAt, updatedAt (iso), deletedAt: iso|null`.
    - `MindMapSettingsSchema { layout, version }`.
    - `MindMapSnapshotSchema { boardId, revision: RevisionSchema, settings, topics }` (live topics only).
  - Operations (each `z.strictObject`; existing-object operations carry `topicId` and `expectedVersion`):
    - `ADD_TOPIC { topicId, payload: { parentId, orderKey, side: TopicSide|null, title } }`
    - `UPDATE_TOPIC { topicId, expectedVersion, payload: { changes: { title } } }`. `changes` is a strict partial and
      must be non-empty; MM2 adds fields.
    - `MOVE_TOPIC { topicId, expectedVersion, payload: { parentId, orderKey, side } }`
    - `DELETE_TOPIC { topicId, expectedVersion, payload: {} }`
    - `RESTORE_TOPIC { topicId, expectedVersion, payload: {} }`
    - `UPDATE_MAP { expectedVersion, payload: { changes: { layout } } }`
  - Batch contracts:
    - `MindMapOperationSchema`: a discriminated union over the operations above; type `MindMapOperation`.
    - `MindMapOperationRequestSchema { operationId, boardId, clientId: ClientIdSchema, baseRevision, operations (1..200) }`.
    - `TopicResolutionSchema { topicId, kind: z.enum(['REATTACHED','MOVE_REJECTED']), parentId: Id|null }`.
    - `MindMapOperationResultSchema { operationId, revision, topics: MindMapTopic[], settings: MindMapSettings|null, resolutions: TopicResolution[], duplicate: boolean }`.
      `topics` holds every topic the batch changed, including soft-deleted ones with `deletedAt`.
    - `CommittedMindMapOperationSchema { operationId, revision, actorId, clientId, operations, topics, settings, createdAt }`.
  - Changes and conflicts:
    - `MindMapChangesQuerySchema { afterRevision, limit? }`.
    - `MindMapChangesResponseSchema { boardId, revision, operations: CommittedMindMapOperation[], hasMore }`.
    - `MindMapConflictSchema { target: z.enum(['TOPIC','MAP']), id, current: MindMapTopic | MindMapSettings | null }`.
    - `MindMapConflictResponseSchema = ErrorResponseSchema.extend({ conflicts: z.array(MindMapConflictSchema) })`.
  - View state:
    - `MindMapViewStateSchema { collapsed: z.array(IdSchema).max(10000) }`.
    - `SaveMindMapViewStateRequestSchema = MindMapViewStateSchema`.

- [ ] **Step 1: Write failing tests** in `mindmaps.test.ts`:
  - An `ADD_TOPIC` with a 2 001-character title is rejected.
  - `UPDATE_TOPIC` with empty `changes` is rejected.
  - An unknown key in `payload` is rejected (strict).
  - A batch of 201 operations is rejected.
  - A valid batch mixing all six types parses.
  - `MindMapLayoutSchema.parse('TREE')` throws in MM1.
- [ ] **Step 2: Run and confirm failure.**
  - Run: `pnpm --filter @board/contracts test -- mindmaps`
  - Expected: FAIL (module missing).
- [ ] **Step 3: Implement the schemas** listed in Interfaces. Reuse `IdSchema`, `RevisionSchema`, `OrderKeySchema`,
      `ClientIdSchema` and `ErrorResponseSchema`; move them to `common` if they are not exported from there yet.
- [ ] **Step 4: Run and confirm pass.** Then run `pnpm --filter @board/contracts build` (consumers use `dist`).
- [ ] **Step 5: Commit.** `git commit -m "feat(contracts): mind map topics, operations and view state"`

### Task 3: Mindmaps domain

**Files:**

- Create: `apps/api/src/modules/mindmaps/domain/topic.ts`
- Create: `apps/api/src/modules/mindmaps/domain/topic.spec.ts`
- Create: `apps/api/src/modules/mindmaps/domain/topic-tree.ts`
- Create: `apps/api/src/modules/mindmaps/domain/topic-tree.spec.ts`
- Create: `apps/api/src/modules/mindmaps/domain/mind-map.ts` (settings aggregate)
- Create: `apps/api/src/modules/mindmaps/domain/mindmap.exceptions.ts`
- Create: `apps/api/src/modules/mindmaps/domain/repositories.ts`
- Create: `apps/api/src/modules/mindmaps/domain/index.ts`

**Interfaces:**

- Produces:
  - `Topic` entity:
    - `Topic.create({ id, boardId, parentId, orderKey, side, title, actorId, now })` and
      `Topic.restore(props: TopicProps)`.
    - Methods: `rename(title, actorId, now)`, `move({ parentId, orderKey, side }, actorId, now)`,
      `delete(actorId, now)`, `undelete(actorId, now)`.
    - Getters: `id, boardId, parentId, orderKey, side, title, version, deletedAt, isRoot`.
    - Every change increments `version`. `requireVersion(expected)` throws `TopicVersionConflictException`.
  - `MindMap` (settings):
    - `MindMap.initial(boardId, now)` gives `layout: 'MAP'`, `version: 1`, `revision: 0n`.
    - `changeLayout(layout, expectedVersion, now)`; `revision` getter.
  - `TopicTree` (pure domain service, no I/O):
    - `resolveParent(requestedParentId, chain: AncestorChain): { parentId: string; reattached: boolean }`.
      `AncestorChain` is the requested parent followed by its ancestors up to the root, each `{ id, deletedAt }`.
      The result is the first live entry.
    - `createsCycle(topicId, chain): boolean`: true when `topicId` is in the target's chain.
    - `sideFor(parentIsRoot, requested: TopicSide|null): TopicSide|null`. Root children default to `RIGHT` when the
      client sends `null`. Non-root children are always `null`.
  - Exceptions:
    - `RootTopicImmutableException` (RULE_VIOLATION, `ROOT_TOPIC_IMMUTABLE`)
    - `TopicVersionConflictException` (VERSION_CONFLICT)
    - `TopicNotFoundException` (NOT_FOUND, `TOPIC_NOT_FOUND`)
    - `TopicLimitExceededException` (RULE_VIOLATION, `TOPIC_LIMIT_EXCEEDED`)
    - `MindMapVersionConflictException`
    - `TopicAlreadyExistsException` (CONFLICT, `TOPIC_EXISTS`)
  - Ports (Symbol tokens next to their interfaces):
    - `MIND_MAP_REPOSITORY`: `{ lock(boardId, now): Promise<MindMap>`, which creates the map row and the root topic
      when missing; `save(map) }`.
    - `TOPIC_REPOSITORY`: `{ findByIds(boardId, ids, opts: { includeDeleted: boolean }); ancestorChain(boardId, topicId): Promise<AncestorChain>; liveDescendantIds(boardId, topicId): Promise<string[]>; countLive(boardId): Promise<number>; existsElsewhere(id, boardId): Promise<boolean>; saveAll(topics) }`.
    - `MIND_MAP_JOURNAL`: `{ find(boardId, operationId); append(entry: MindMapJournalEntry) }`. The entry has the
      same shape as canvas `JournalEntry`.

- [ ] **Step 1: Write failing specs.**
  - `topic.spec.ts`:
    - Renaming the root works.
    - `move` or `delete` on the root (`id === boardId`) throws `RootTopicImmutableException`.
    - `rename` bumps `version` 1→2.
    - `requireVersion(1)` after a rename throws.
    - `undelete` clears `deletedAt`.
  - `topic-tree.spec.ts`:
    - With chain `[B deleted, A deleted, root live]`, `resolveParent` gives `{ parentId: root, reattached: true }`.
    - With chain `[B live, …]` it gives `{ B, reattached: false }`.
    - `createsCycle('A', [C, A, root]) === true`.
    - `sideFor(true, null) === 'RIGHT'`; `sideFor(false, 'LEFT') === null`.
- [ ] **Step 2: Run and confirm failure.**
  - Run: `pnpm --filter @board/api test -- mindmaps/domain`
  - Expected: FAIL.
- [ ] **Step 3: Implement** the domain files (no framework imports; follow `canvas-element.ts` for the
      `create` / `restore` / props style).
- [ ] **Step 4: Run and confirm pass.**
- [ ] **Step 5: Commit.** `git commit -m "feat(mindmaps): topic domain and tree rules"`

### Task 4: Persistence (Prisma schema, repositories, read model)

**Files:**

- Create: `apps/api/prisma/schema/mindmaps.prisma`
- Create: migration via `pnpm --filter @board/api exec prisma migrate dev --name mindmaps`
- Modify: `apps/api/prisma/schema/boards.prisma` (back-relations)
- Create: `apps/api/src/modules/mindmaps/infrastructure/prisma-mindmap.repositories.ts`
- Create: `apps/api/src/modules/mindmaps/infrastructure/prisma-mindmap.read-model.ts`
- Create: `apps/api/src/modules/mindmaps/application/ports.ts`

**Interfaces:**

- Consumes: the Task 3 ports. Uses `PrismaTransactionManager.executor` as `PrismaBoardRevisions` does.
- Produces:
  - Tables (snake_case, `@db.Uuid`, `Timestamptz(3)`, `onDelete: Cascade` to `Board`):
    - `mind_maps (board_id PK, revision bigint, layout varchar(16), version int, updated_at)`
    - `mind_map_topics (id PK, board_id, parent_id null, order_key varchar(128), side varchar(8) null, title varchar(2000), version, created_by, updated_by, created_at, updated_at, deleted_at)`
      with indexes `(board_id, deleted_at)` and `(board_id, parent_id)`.
    - `mind_map_operations` (same columns and uniques as `board_operations`).
    - `mind_map_view_states (board_id, user_id, collapsed uuid[], updated_at, PK(board_id,user_id))`.
  - `MIND_MAP_READ_MODEL`: `{ snapshot(boardId): Promise<{ revision: bigint; settings; topics }>; changes(boardId, afterRevision, limit) }`.
    When the map row is missing, `snapshot` returns revision `0n`, default settings (`layout: 'MAP'`, `version: 1`)
    and a **virtual root** `{ id: boardId, parentId: null, orderKey: 'a0', side: null, title: 'Central Topic', version: 1 }`.
    Its `createdBy` / `updatedBy` come from `boards.owner_id` and its `createdAt` / `updatedAt` from the board's
    `created_at`, both read with a raw query (the read side may join across tables in the same database; no
    repository of another module is used).
  - `VIEW_STATE_STORE`: `{ get(boardId, userId): Promise<string[]>; put(boardId, userId, collapsed: string[], now) }`.

- [ ] **Step 1: Write the schema and generate.**
  - Run: `pnpm --filter @board/api db:generate`
  - Expected: success.
- [ ] **Step 2: Write `lock` as raw SQL**, following `PrismaBoardRevisions.lock`:
  - `INSERT INTO mind_maps … ON CONFLICT DO NOTHING`.
  - `INSERT INTO mind_map_topics (root) … ON CONFLICT DO NOTHING`, root id = board id, title
    `'Central Topic'`, order key `'a0'`, actor = board owner.
  - `SELECT … FOR UPDATE`.
  - Throw if not in a transaction.
- [ ] **Step 3: Implement `ancestorChain`** as a recursive CTE over `mind_map_topics` (deleted rows included, depth cap
      10 000), returning rows from the topic upward. The other repository methods follow
      `prisma-canvas.repositories.ts`.
- [ ] **Step 4: Typecheck.**
  - Run: `pnpm --filter @board/api typecheck`
  - Expected: PASS. Repository behaviour is covered by the Task 6 integration tests.
- [ ] **Step 5: Commit.** `git commit -m "feat(mindmaps): persistence"`

### Task 5: Apply operations, queries and view state (application layer)

**Files:**

- Create: `apps/api/src/modules/mindmaps/application/mindmap-access.ts`
- Create: `apps/api/src/modules/mindmaps/application/apply-mindmap-operations.ts`
- Create: `apps/api/src/modules/mindmaps/application/apply-mindmap-operations.spec.ts`
- Create: `apps/api/src/modules/mindmaps/application/queries.ts`
- Create: `apps/api/src/modules/mindmaps/application/view-state.ts`
- Create: `apps/api/src/modules/mindmaps/application/views.ts`
- Create: `apps/api/src/modules/mindmaps/application/events.ts`
- Create: `apps/api/src/modules/mindmaps/application/index.ts`

**Interfaces:**

- Consumes: Task 3 ports, Task 4 read model, `BOARD_DIRECTORY`, `TRANSACTION_MANAGER`, `CLOCK`, `EventBus`.
- Produces:
  - `MindMapAccess`:
    - `requireViewable(boardId, userId)` throws `MindMapNotFoundException` when the user cannot view, and
      `MindMapWrongBoardKindException` (CONFLICT, `WRONG_BOARD_KIND`) when `kind !== 'MIND_MAP'`.
    - `requireEditable` throws `MindMapEditDeniedException` (FORBIDDEN).
  - `ApplyMindMapOperationsCommand(actorId, boardId, batch: MindMapOperationRequest)` → `MindMapOperationResult`.
  - Queries:
    - `GetMindMapSnapshotQuery(userId, boardId)` → `MindMapSnapshot`.
    - `GetMindMapChangesQuery(userId, boardId, afterRevision: bigint, limit)` → `MindMapChangesResponse`.
    - `GetMindMapViewStateQuery(userId, boardId)` → `MindMapViewState`. Any viewer may read and save their own state.
  - `SaveMindMapViewStateCommand(userId, boardId, collapsed)` → `void`. Ids that are not topics of this map are
    filtered out.
  - `MindMapOperationsAppliedEvent(boardId, operation: CommittedMindMapOperation)`: in-process, for the later live
    step.
  - `MindMapConflictException(conflicts)` with `extensions.conflicts`.
  - `BatchBoardMismatchException` is reused from canvas only if it is exported from shared; otherwise create a
    mindmaps one with the same reason `BOARD_MISMATCH`.

Handler algorithm (mirrors `ApplyBoardOperationsHandler`). Operations are applied **in order**, against an in-memory
working set loaded lazily from `TOPIC_REPOSITORY`, so later operations see earlier ones in the same batch.

1. Check access, then check that `batch.boardId` matches the board.
2. `tx.run`:
   1. `map = maps.lock(boardId, now)`.
   2. Idempotency through `journal.find`, as in canvas: a duplicate returns the stored result with `duplicate: true`.
3. For each operation:
   - **`ADD_TOPIC`:**
     - `existsElsewhere` or an already existing id → `TopicAlreadyExistsException`.
     - Live count + adds > 10 000 → `TopicLimitExceededException`.
     - Resolve the parent with `TopicTree.resolveParent` (the chain comes from the working set or
       `ancestorChain`). A parent missing entirely → `TopicNotFoundException`.
     - If reattached, push a `REATTACHED` resolution and keep the requested `orderKey`. Ties are broken by id; the
       client renormalises.
     - `side = sideFor(parent is root, requested)`.
   - **`UPDATE_TOPIC`:** `requireVersion`, then rename.
   - **`MOVE_TOPIC`:**
     - `requireVersion`.
     - Resolve the parent as for adds.
     - If `createsCycle`, push `MOVE_REJECTED` (with the current `parentId`) and skip the operation.
     - Otherwise move.
   - **`DELETE_TOPIC`:**
     - `requireVersion`.
     - Delete the topic and every `liveDescendantIds` entry with the same `now`. All of them go into the result
       `topics`.
   - **`RESTORE_TOPIC`:**
     - `requireVersion` against the deleted row's version.
     - Undelete it.
     - If its parent is deleted, re-attach through `resolveParent` and push `REATTACHED`.
   - **`UPDATE_MAP`:** `changeLayout`.
4. Version exceptions are collected into `MindMapConflictException`, as canvas does: the whole batch is rejected and
   nothing is committed.
5. Save, `map.revision + 1n`, append to the journal, publish the event after commit.

- [ ] **Step 1: Write failing unit tests** (in-memory fakes of the ports; no Nest) in
      `apply-mindmap-operations.spec.ts`:
  - `adds child and sibling in one batch (second ADD's parent is the first ADD)`
  - `re-attaches ADD under nearest live ancestor when parent was deleted` → `resolutions[0] = { kind: 'REATTACHED', parentId: root }`
  - `rejects only the cycling MOVE` (A→child of its own descendant). The other operation in the batch commits; the
    result has `MOVE_REJECTED`.
  - `two batches adding children under the same parent both succeed` (a parent version that is unchanged means
    `expectedVersion` is not needed for adds).
  - `stale UPDATE_TOPIC rejects the batch with conflict carrying current topic`
  - `DELETE_TOPIC soft-deletes the subtree; RESTORE_TOPIC of a child whose parent is deleted re-attaches it`
  - `root cannot be deleted or moved`
  - `duplicate operationId returns stored result with duplicate: true`
  - `viewer gets MindMapEditDeniedException; whiteboard board gets WRONG_BOARD_KIND`
  - `10 001st live topic is rejected`
- [ ] **Step 2: Run and confirm failure.**
  - Run: `pnpm --filter @board/api test -- apply-mindmap-operations`
  - Expected: FAIL.
- [ ] **Step 3: Implement** the handler, queries, view-state command and query, and views (domain → contract mappers).
- [ ] **Step 4: Run and confirm pass.**
- [ ] **Step 5: Commit.** `git commit -m "feat(mindmaps): apply operations, snapshot, changes, view state"`

### Task 6: Controller, module wiring, integration tests

**Files:**

- Create: `apps/api/src/modules/mindmaps/presentation/mindmaps.controller.ts`
- Create: `apps/api/src/modules/mindmaps/mindmaps.module.ts`
- Modify: `apps/api/src/app.module.ts` (add `MindMapsModule` after `CanvasModule`)
- Create: `apps/api/test/mindmaps.int-spec.ts`

**Interfaces:**

- Produces REST routes (`@Controller('boards/:boardId/mindmap')`, `ZodValidationPipe`, `@CurrentAuth()`):
  - `GET /` → `MindMapSnapshot`
  - `POST /operations` (200) → `MindMapOperationResult`. A conflict gives 409 `MindMapConflictResponse`.
  - `GET /changes?afterRevision=&limit=` → `MindMapChangesResponse`
  - `GET /view` → `MindMapViewState`
  - `PUT /view` (204)
- The module imports `BoardsModule` (for `BOARD_DIRECTORY`) and binds the providers like `canvas.module.ts`.

- [ ] **Step 1: Write failing integration tests** (`startTestApp`, `signUp`, HTTP setup as in `canvas.int-spec.ts`):
  - `new mind map snapshot has revision 0 and root titled Central Topic with id = boardId`
  - `first batch creates map row lazily; revision becomes 1; snapshot returns the added topics`
  - `changes?afterRevision=0 returns the committed batch`
  - `editor member can write; viewer (BoardPermission VIEWER) gets 403 on POST and 200 on GET`
  - `viewer can PUT and GET own view state; another user's state is independent`
  - `whiteboard board → 409 WRONG_BOARD_KIND on all mindmap routes`
  - `board deletion removes mind map rows` (via `sql`)
  - `concurrent batches from two users on different topics both commit (Promise.all)`
- [ ] **Step 2: Run and confirm failure.**
  - Run: `pnpm --filter @board/api test:integration -- mindmaps`
  - Expected: FAIL (404 routes).
- [ ] **Step 3: Implement** the controller and module; register the module in the app.
- [ ] **Step 4: Run and confirm pass.** Then run the full `pnpm test:integration` (catches regressions from Task 1).
- [ ] **Step 5: Commit.** `git commit -m "feat(mindmaps): REST endpoints"`

### Task 7: `@board/mindmap-engine` – package, ordering, layouts

**Files:**

- Create: `packages/mindmap-engine/package.json`, copying `packages/canvas-engine`'s shape:
  - name `@board/mindmap-engine`
  - dependency `fractional-indexing: 4.0.0`
  - devDependency `@board/contracts: workspace:*` (types only)
- Create: `tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts`, `eslint.config.js` (same as canvas-engine)
- Create: `src/types.ts`, `src/ordering.ts`, `src/tree.ts`, `src/layout/{index,map,logic,org,connectors}.ts`
- Create: tests next to each file
- Create: `src/index.ts`
- Modify: `docker-compose.dev.yml` `x-dev-volumes` (`/app/packages/mindmap-engine/node_modules`, `/dist`)
- Modify: `apps/web/package.json` (`"@board/mindmap-engine": "workspace:*"`)

**Interfaces:**

- Produces:
  - Types and tree helpers:
    - `TopicNode { id; parentId: string|null; orderKey; side: 'LEFT'|'RIGHT'|null; width; height }`. Sizes come
      from the web measurer.
    - `MindMapTree`: `buildTree(nodes, rootId): MindMapTree`, with children sorted by `(orderKey, id)`.
    - `childrenOf(tree, id): string[]`, `parentOf`, `depthOf`, `isAncestor(tree, a, b)`.
    - `visibleTree(tree, collapsed: ReadonlySet<string>): MindMapTree`.
  - Ordering: `keyBetween(a: string|null, b: string|null): string` and `keysBetween(a, b, n): string[]`, both
    wrapping `fractional-indexing`.
  - Layout entry point:
    - `layoutMindMap(tree, layout: 'MAP'|'LOGIC_RIGHT'|'ORG_DOWN', options?: LayoutOptions): MindMapLayoutResult`.
    - `LayoutOptions { hGap = 40, vGap = 12, levelGap = { MAP: 56, LOGIC_RIGHT: 56, ORG_DOWN: 48 } }`.
    - `MindMapLayoutResult { boxes: Map<id, { x; y; width; height; side: 'LEFT'|'RIGHT'|'DOWN' }>; connectors: Array<{ from; to; points: number[] }>; bounds }`.
      The root is centred at (0,0).
  - Connectors: `connectorPath(parentBox, childBox, direction)` returns the points of a cubic curve. MM2 adds line
    styles.
- Algorithm: tidy tree.
  - Each subtree is laid out once, bottom-up, and its extent along the stacking axis is the sum of its children's
    extents plus `vGap`.
  - The parent is centred on its children's span.
  - `MAP` lays out left and right root children as two `LOGIC` trees mirrored on x.
  - `ORG_DOWN` swaps the axes.
  - Memoise per subtree on a content key (ids, sizes, collapsed) so an edit recomputes only the dirty path. That is
    what meets the 16 ms target.

- [ ] **Step 1: Write failing tests:**
  - `ordering.test.ts`: `keyBetween(null,null) < keyBetween(k,null)`.
  - `tree.test.ts`: sorting with an orderKey tie broken by id; `visibleTree` hides descendants of collapsed nodes.
  - Layout invariants for each of the 3 layouts on generated trees (1, 5, 50 and 2 000 nodes, random sizes
    20–600 × 20–400, including a 2 000-char-high box):
    - no two boxes overlap
    - every child is on its side (`MAP` left children have `x + width < root.x`)
    - siblings appear in order
    - the layout is deterministic: same input gives deep-equal output
  - Stability: adding a leaf under branch A does not change any box in a disjoint branch B on the other side
    (`MAP`).
  - Performance: relayout after one leaf insert on a 2 000-node tree takes `< 16 ms` on average over 20 runs
    (`performance.now()`, skipped on CI when `process.env.CI_SLOW`).
- [ ] **Step 2: Run and confirm failure.**
  - Run: `pnpm --filter @board/mindmap-engine test`
  - Expected: FAIL.
- [ ] **Step 3: Implement** per the algorithm above.
- [ ] **Step 4: Run and confirm pass.** Then `pnpm install`, then `pnpm --filter @board/mindmap-engine build`.
- [ ] **Step 5: Commit.** `git commit -m "feat(mindmap-engine): tree, ordering and layouts"`

### Task 8: Engine – structure edits and spatial navigation

**Files:**

- Create: `packages/mindmap-engine/src/structure.ts`
- Create: `packages/mindmap-engine/src/structure.test.ts`
- Create: `packages/mindmap-engine/src/navigation.ts`
- Create: `packages/mindmap-engine/src/navigation.test.ts`
- Modify: `packages/mindmap-engine/src/index.ts`

**Interfaces:**

- Produces pure functions that return a `TreeEdit`. The web store applies it; the server is never asked.
  - `TreeEdit`:
    - `{ add?: Array<{ id; parentId; orderKey; side; title }>; move?: Array<{ id; parentId; orderKey; side }>; remove?: string[]; select: string; edit: boolean }`
    - `id` values come from an injected `newId: () => string`.
  - Creating topics:
    - `addChild(tree, id, newId)`: appended last.
    - `addSibling(tree, id, newId, where: 'after'|'before')`: on the root, `addChild` is used instead.
    - Root children get `side`, the side with fewer descendants; a tie goes `RIGHT`.
    - `insertParent(tree, id, newId)`: the new topic takes `id`'s place and `id` becomes its only child. A no-op on
      the root.
  - Moving topics:
    - `moveAmongSiblings(tree, id, dir: -1|1)`: in `MAP`, moving the first right child up moves nothing.
    - `indent(tree, id)`: becomes the last child of the previous sibling; a no-op if there is none.
    - `outdent(tree, id)`: becomes the sibling after its parent; a no-op for root children.
    - `moveTo(tree, id, target: { parentId; index; side? })`: for drag and drop. Returns `null` for cycles or the
      root.
  - Removing:
    - `removeTopics(tree, ids)` gives `{ remove: topmost ids only, select }`.
    - `removeTopicKeepChildren(tree, id)`: the topic's children take its place, in order, at the parent. On the root
      it does nothing.
    - Selection moves to the next sibling, else the previous, else the parent.
  - Navigation: `navigate(tree, layoutResult, from, dir: 'up'|'down'|'left'|'right'): string`. It is layout-aware:
    - In `LOGIC_RIGHT`, `right` goes to the first child (or the middle child, following XMind: use the
      **middle-most by y**), `left` to the parent, and `up`/`down` to the nearest box in that direction whose
      vertical overlap or centre distance is smallest.
    - In `MAP`, on the left side, `left` means the child.
    - In `ORG_DOWN`, the axes are swapped.

- [ ] **Step 1: Write failing tests:**
  - Each function on a fixture tree `root → A(A1,A2), B`. Root children are `A: RIGHT`, `B: LEFT`.
  - `addSibling(root)` adds a child.
  - Order keys of added siblings sort between the neighbours.
  - `indent(A2)` puts it under `A1`.
  - `outdent(A1)` puts it after `A`.
  - `insertParent(A)` keeps `A`'s side on the new parent.
  - `removeTopics([A, A1])` gives `remove: [A]`, `select: B`.
  - Navigation tables for all three layouts.
- [ ] **Step 2: Run and confirm failure.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and confirm pass**, then build.
- [ ] **Step 5: Commit.** `git commit -m "feat(mindmap-engine): structure edits and navigation"`

### Task 9: Web – API client, store, undo history, shortcuts

**Files:**

- Modify: `packages/api-client/src/endpoints.ts`
- Modify: `packages/api-client/src/index.ts`
- Modify: `apps/web/src/services/api-client.ts`
- Create: `apps/web/src/features/mindmaps/queries.ts`
- Create: `apps/web/src/features/mindmaps/stores/mindmap-store.ts` (+ `.test.ts`)
- Create: `apps/web/src/features/mindmaps/history/mindmap-history.ts` (+ `.test.ts`)
- Create: `apps/web/src/features/mindmaps/hooks/mindmap-shortcuts.ts` (+ `.test.ts`)

**Interfaces:**

- Produces:
  - `createMindMapsApi(http)` → `{ snapshot(boardId, signal?), apply(batch), changes(boardId, afterRevision, limit?), viewState(boardId), saveViewState(boardId, state) }`.
    Also `type MindMapsApi` and `mindMapConflictsOf(error)`.
  - Queries: `mindMapKeys`, `mindMapSnapshotQuery(boardId)`, `mindMapViewStateQuery(boardId)`.
  - `useMindMapStore` (Zustand + immer):
    - State:
      - `session { boardId, userId, canEdit }`
      - `topics: Record<id, MindMapTopic>`
      - `settings`
      - `selection: string[]` with `primary: string | null`
      - `editing: { id, initialText?: string } | null`
      - `collapsed: Set<string>`
      - `view: 'map'|'outline'`
    - Actions:
      - Session: `start(session, snapshot, collapsed)`.
      - Edits: `applyEdit(edit: TreeEdit)` (from Task 8) and `rename(id, title)`.
      - Selection and editing: `select(ids, primary)`, `startEditing(id, initialText?)`, `stopEditing()`.
      - View: `toggleCollapsed(id)`, `setLayout(layout)`, `setView(view)`.
      - Server results: `applyAuthoritative(topics, settings?)` and `restoreStates(map)`.
    - Changes notify `subscribeMindMapChanges(listener: ({ ids, previous, settingsPrevious? }) => void)`, the same
      pattern as `subscribeCanvasChanges`.
  - History: `MindMapHistory(target)` mirrors `UndoHistory`:
    - `record(ids, previous)`, `undo()`, `redo()`, `HISTORY_LIMIT = 100`.
    - One `rename` per edit session is one step.
    - A `TreeEdit` is one step, including its auto-selection.
    - Collapse is never recorded.
  - Shortcuts: `resolveMindMapShortcut(input: KeyInput & { editing: boolean; isComposing: boolean }): MindMapAction | null`,
    with the action set from the spec's keyboard table:
    - Creating topics:
      - `addChild` (Tab)
      - `addSibling` (Enter after, Shift+Enter before)
      - `insertParent` (Mod+Enter)
    - Editing:
      - `startEdit` with `text` (a printable key) or `text: undefined` (F2 / Space)
      - `commitEdit`, `cancelEdit`, `commitAndAddChild`
    - Moving the selection and topics:
      - `navigate` (arrows)
      - `moveAmongSiblings` (Alt+↑/↓)
      - `indent` / `outdent` (Alt+→/←)
    - Folding: `toggleCollapse` (Mod+/), `expandAll` (Mod+Alt+/).
    - Other actions:
      - `delete` (Delete/Backspace)
      - `deleteKeepChildren` (Mod+Shift+Backspace; check in Chrome, Firefox and Safari)
      - `undo` / `redo`
      - `toggleView` (Mod+Shift+O)
      - `selectRoot` (Home)
  - `Mod` is `metaKey` on macOS and `ctrlKey` elsewhere. `isMac` is passed in, so the function stays pure.

- [ ] **Step 1: Write failing tests:**
  - Shortcuts:
    - **`AltGr+a` (`ctrlKey&&altKey`, `key:'ą'`) on Windows gives `startEdit 'ą'`.**
    - **`Option+s` (`altKey`, `key:'ś'`) on macOS gives `startEdit 'ś'`.**
    - `key:'Dead'` or `isComposing` gives `startEdit undefined`.
    - `Alt+ArrowLeft` gives `outdent`, `Tab` while editing gives `commitAndAddChild`, `Shift+Enter` while editing
      gives `null` (newline in the textarea), and `Mod+Z` while editing gives `null`.
  - Store: `applyEdit` adds topics and selects the new one with `editing` set. Notifications carry `previous` for each
    changed id.
  - History: undoing an `addChild` removes the topic and restores the selection. Redo re-adds it with the same id.
    `toggleCollapsed` leaves `canUndo` false.
- [ ] **Step 2: Run and confirm failure.**
  - Run: `pnpm --filter @board/web test -- mindmaps`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and confirm pass.**
- [ ] **Step 5: Commit.** `git commit -m "feat(web): mind map store, history and shortcuts"`

### Task 10: Web – sync with offline queue

**Files:**

- Create: `apps/web/src/features/mindmaps/sync/topic-diff.ts` (+ `.test.ts`)
- Create: `apps/web/src/features/mindmaps/sync/mindmap-sync.ts` (+ `.test.ts`)
- Create: `apps/web/src/features/mindmaps/sync/offline-queue.ts` (+ `.test.ts`)
- Create: `apps/web/src/features/mindmaps/sync/connect-mindmap-sync.ts`
- Modify: `apps/web/package.json`: devDependency `fake-indexeddb`, pinned. Check the latest version's `engines`
  before adding and record the version in `PROGRESS.md`.

**Interfaces:**

- Consumes: the store's `subscribeMindMapChanges` and `applyAuthoritative`; `MindMapsApi`.
- Produces:
  - `diffTopic(base?, current?, tombstone?)`: an operation like `diffElement`. A missing base plus a tombstone gives
    `RESTORE_TOPIC`, with any further differences following in the next batch. A changed parent / orderKey / side
    gives `MOVE_TOPIC`; a changed title gives `UPDATE_TOPIC`.
  - `MindMapSync`, mirroring `CanvasSync`:
    - Options: `{ boardId, clientId, revision, confirmed, api, queue: OfflineQueue, topics(), settings(), applyAuthoritative, onStatus, onConflict(message, lostText?: string), debounceMs = 500, maxDelayMs = 3000 }`.
    - Members: `flush()`, `applyRemote(committed)`, `unsaved`, `baseRevision`, `dispose()`.
    - Batch ordering:
      - Adds are ordered parent-first (topological order on the working tree).
      - Only the topmost deletion is sent; descendants arrive with the result.
      - Restores are parent-first.
    - After a commit whose `revision !== baseRevision + 1`, call (plan deviation from the spec: the client fetches
      missed changes, so the commit response stays small) `api.changes(afterRevision = baseRevision)` and
      apply the result.
    - On 409, apply the `conflicts[].current` states and drop the local conflicting change. Call
      `onConflict('This map was changed by someone else.', lostTitle)`.
    - When the window regains focus (`visibilitychange` → visible), pull changes.
  - `OfflineQueue` (IndexedDB database `board-mindmaps`, store `queues`, key `[boardId, userId, clientId]`):
    - `save(entry: { boardId; userId; clientId; inFlight: MindMapOperationRequest | null; dirty: Record<id, MindMapTopic | null>; settings?: MindMapSettings; updatedAt })`
    - `remove(key)`
    - `adoptable(boardId, userId): Promise<Entry[]>`: returns entries whose `clientId` lock
      `mindmap-queue:${clientId}` can be obtained via `navigator.locks.request(name, { ifAvailable: true })`.
    - Each tab holds its own lock for its lifetime.
    - Saving happens on every local change, debounced to 100 ms, and synchronously on `pagehide` via the last
      pending write.
  - `connectMindMapSync(boardId, snapshot, userId)` → `{ sync, disconnect }`:
    1. Creates `clientId = crypto.randomUUID()`.
    2. Adopts queues: it resends each `inFlight` request first, with the **same `operationId`**, then overlays
       `dirty` onto the store and lets the normal diff send the rest. Adopted queues are removed once acknowledged.
    3. Shows `"N unsaved changes from your last session are being saved"` through `onStatus`.
    4. A 403 / 404 on adopt discards the queue with the notice `"Unsaved changes to this map could not be saved because you no longer have access."`.

- [ ] **Step 1: Write failing tests** (Vitest, `fake-indexeddb/auto`, a fake `navigator.locks`, fake timers, a fake
      API with controllable latency):
  - `20 rapid addChild/rename edits while one batch is in flight are all committed in order, parents before children`
  - `server REATTACHED resolution updates local parent without conflict notice`
  - `409 on UPDATE_TOPIC reports lost title via onConflict and keeps server title`
  - `pending queue persisted; new sync instance adopts it and resends inFlight with the same operationId`
  - `queue locked by another live tab is not adopted`
  - `403 on adopt discards queue and reports notice`
  - `commit with revision gap pulls changes`
  - `deleting a subtree sends one DELETE_TOPIC`
- [ ] **Step 2: Run and confirm failure.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and confirm pass.**
- [ ] **Step 5: Commit.** `git commit -m "feat(web): mind map sync with offline queue"`

### Task 11: Web – map view (Konva), editing overlay, drag and drop, folding

**Files:**

- Create: `apps/web/src/features/mindmaps/model/measure-topic.ts` (+ `.test.ts`)
- Create: `apps/web/src/features/mindmaps/model/use-layout.ts`
- Create: `apps/web/src/features/mindmaps/components/mindmap-editor.tsx`
- Create: `apps/web/src/features/mindmaps/components/map-view.tsx`
- Create: `apps/web/src/features/mindmaps/components/topic-node.tsx`
- Create: `apps/web/src/features/mindmaps/components/topic-editor-overlay.tsx`
- Create: `apps/web/src/features/mindmaps/components/mindmap-toolbar.tsx`
- Create: `apps/web/src/features/mindmaps/components/topic-context-menu.tsx`
- Create: `apps/web/src/features/mindmaps/hooks/use-mindmap-keyboard.ts`
- Create: `apps/web/src/features/mindmaps/hooks/use-view-state.ts`

**Interfaces:**

- Consumes: Tasks 7–10.
- Produces:
  - `MindMapEditor({ board, user, snapshot, viewState })`: the default export, lazy-loaded client-only.
  - `measureTopic(title, level: 0|1|2) → { width, height }`:
    - Canvas `measureText` with the theme's font per level.
    - `max width 320` with word wrap; explicit `\n` respected.
    - Empty title is measured as `Topic`.
    - Results cached by `(title, level)`.
- Behaviour:
  - Viewport and rendering:
    - Pan with the wheel, zoom with Mod+wheel (reuse the viewport helpers from `@board/canvas-engine`).
    - Fit and centre on load.
    - Cull boxes outside the viewport.
    - Selected topics are outlined.
    - A collapsed topic shows a badge with the hidden descendant count; clicking it expands.
  - Editing:
    - The `TopicEditorOverlay` textarea is positioned with world → screen.
    - Enter commits, Shift+Enter inserts a newline, Esc cancels, Tab commits and adds a child.
    - `initialText` replaces the title.
    - Focus returns to the stage after the commit.
  - Drag and drop:
    - Dragging a topic shows a drop indicator: the target is the nearest box; the position before, after or child is
      chosen by pointer position.
    - The drop calls `moveTo`; an invalid drop snaps back.
  - Mouse:
    - Click selects; shift-click and a drag box on empty space with Shift extend the selection.
    - Hovering a topic shows a `+` handle that adds a child.
  - Context menu (`@board/ui` `ContextMenu`): add child, sibling, parent, collapse/expand, delete, delete topic
    only.
  - Shortcuts dialog (`?`): it lists the MM1 keys. Reuse the canvas dialog component if it accepts a list of
    entries; otherwise create `mindmap-shortcuts-dialog.tsx`. Later parts add their keys.
  - Toolbar:
    - Back link, board name, a `Map | Outline` toggle, a layout select (three options with labels
      `Mind map`, `Logic chart`, `Org chart`), a `Share` link to settings, and the sync status
      (`Saved` / `Saving…` / `Offline – changes kept on this device` / `Error`).
  - Read-only (`!canEdit`): no editing, drag or creation; navigation and collapse still work.
  - View state: `toggleCollapsed` is debounced (1 s) to `PUT /view`.

- [ ] **Step 1: Write failing tests:**
  - `measure-topic.test.ts` (jsdom with a mocked canvas context):
    - an empty title measures like `Topic`
    - 30 lines give height ≈ 30 × the line height
    - a 2 000-char title wraps at width ≤ 320
  - A component test for the overlay:
    - Typing `ą` with `initialText` gives the value `ą`.
    - Shift+Enter keeps editing.
- [ ] **Step 2: Run and confirm failure.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and confirm pass;** then run `pnpm --filter @board/web build`.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): mind map view with keyboard editing"`

### Task 12: Web – outline view, route by kind, dashboard

**Files:**

- Create: `apps/web/src/features/mindmaps/components/outline-view.tsx` (+ `.test.tsx`)
- Modify: `apps/web/src/routes/_authenticated/boards/$boardId/index.tsx`
- Modify: `apps/web/src/features/boards/components/create-board-dialog.tsx`
- Modify: `apps/web/src/features/boards/components/board-card.tsx`

**Interfaces:**

- Consumes: the store and keyboard hook from Tasks 9–11 (the same `resolveMindMapShortcut`).
- Produces:
  - `OutlineView`:
    - A nested `<ul role="tree">` with `aria-level`, `aria-expanded` and `aria-selected`.
    - Each topic row is a contenteditable-free `<div>` showing the title. Editing uses an inline `<textarea>` with
      the same commit semantics as the overlay.
    - In the outline, arrows always mean ↑/↓ = previous/next visible row and ←/→ = parent/first child. The spatial
      navigation is not used there.
  - The route: when `board.data.kind === 'MIND_MAP'`, it lazy-loads `MindMapEditor` with `mindMapSnapshotQuery` and
    `mindMapViewStateQuery` inside `ClientOnly`. Otherwise it keeps the existing `BoardEditor`.
  - Dialog: a type selector `Whiteboard | Mind map` is sent as `kind`. The dashboard button stays `New board`; the
    dialog title is `New board`.
  - Card: a mind-map icon (lucide `Network` or an existing icon set; check which icon library the web app uses) with
    `aria-label="Mind map"`.

- [ ] **Step 1: Write failing tests:**
  - Outline test:
    - Pressing Tab on a selected row adds an indented row in edit mode.
    - Arrow down moves to the next visible row and skips collapsed children.
    - Switching the view keeps the selection.
  - Dialog test (or extend an existing one): selecting `Mind map` posts `kind: 'MIND_MAP'`.
- [ ] **Step 2: Run and confirm failure.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and confirm pass.** Then `pnpm --filter @board/web build` (the route tree regenerates; commit
      `routeTree.gen.ts` only if the plugin changed it).
- [ ] **Step 5: Commit.** `git commit -m "feat(web): outline view and mind map boards in dashboard"`

### Task 13: E2E, docs, plan bookkeeping

**Files:**

- Create: `apps/web/e2e/stack/mindmap.spec.ts`
- Create: `docs/adr/ADR-020-mind-maps.md`
- Modify: `docs/adr/README.md`
- Modify: `docs/API.md`
- Modify: `docs/DATABASE.md`
- Modify: `docs/DOMAIN_MODEL.md`
- Modify: `docs/IMPLEMENTATION_PLAN.md` (new section "Faza 8c – Mapy myśli" with MM1–MM4 checkboxes; tick MM1; update
  "Następny krok")
- Modify: `docs/PROGRESS.md`

- [ ] **Step 1: Write the E2E spec** (helpers: `register`, `createWorkspace`, `open`; create a mind map via the
      dialog's `Mind map` option). Tests:
  - `writes a map from the keyboard`: on the root, type `Plan`, Enter, Tab `Goal`, Enter `Risks`, Tab `Budget`. The
    outline shows the hierarchy; after a reload it is the same.
  - `polish characters start editing`: select a topic, `page.keyboard.type('ąść')`, Enter. The title is `ąść`.
  - `offline edits survive reload`:
    - `context.setOffline(true)`, add 3 topics, wait for `Offline – changes kept on this device`.
    - Close the page, `context.setOffline(false)`, open a new page in the same context on the same map.
    - After the indicator says `Saved`, a second browser context shows the 3 topics.
  - `viewer can fold but not edit` (second user with VIEWER): pressing Tab adds nothing; Mod+/ collapses.
  - `whiteboard still opens canvas editor` (regression).
- [ ] **Step 2: Run it against the stack.**
  - Run: `docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build --renew-anon-volumes -d && pnpm --filter @board/web test:e2e:stack -- mindmap`
  - Expected: PASS. Fix what fails, then re-run.
- [ ] **Step 3: Write ADR-020** (Context: spec 10.1 / 36; Decision: board kind plus a mindmaps context, root id = board
      id, per-user folding, structural rules, IndexedDB queue as a limited deviation from ADR-016; Alternatives: the
      three approaches from the spec; Consequences). Then the API rows (`Done (ADR-020)`), the DATABASE tables, the
      DOMAIN_MODEL section, and the Polish IMPLEMENTATION_PLAN and PROGRESS notes listing the commands run and their
      results.
- [ ] **Step 4: Run the full check.**
  - Run: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm test:integration`
  - Expected: all PASS. Report any failure in `PROGRESS.md` rather than hiding it.
- [ ] **Step 5: Commit.** `git commit -m "test(web): mind map e2e; docs: ADR-020, phase 8c MM1"`
