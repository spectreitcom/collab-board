# Domain model

> Living document — each phase documents the aggregates, value objects, invariants and events it implements.
> Source of truth for requirements: [`app-description.md`](app-description.md) sections 6–18.

## Bounded contexts

| Context             | Classification | Responsibility                              | Module                  | Phase | Status                   |
| ------------------- | -------------- | ------------------------------------------- | ----------------------- | ----- | ------------------------ |
| Identity and Access | Generic        | Authentication, sessions, users             | `modules/identity`      | 2     | Done                     |
| Workspaces          | Supporting     | Teams, membership, roles                    | `modules/workspaces`    | 3     | Done                     |
| Boards              | Core           | Board lifecycle and metadata                | `modules/boards`        | 3     | Done                     |
| Canvas              | Core           | Elements, geometry, board content           | `modules/canvas`        | 5     | Contracts only (Phase 4) |
| Collaboration       | Core           | Real-time synchronization, presence         | `modules/collaboration` | 6     | Planned                  |
| Sharing             | Supporting     | Board permissions, invitations, share links | `modules/sharing`       | 8     | Planned                  |
| Comments            | Supporting     | Threads, replies, mentions                  | `modules/comments`      | 8.3   | Done (whiteboards only)  |
| Notifications       | Supporting     | User notifications                          | `modules/notifications` | 8     | Planned                  |
| Assets              | Supporting     | Uploaded files (S3), link previews          | `modules/assets`        | 4b/9  | Partial (images)         |
| Mindmaps            | Core           | Mind map topics, operations, view state     | `modules/mindmaps`      | 8c    | MM1–MM2 done (ADR-020)   |
| Templates           | Supporting     | Reusable board templates                    | `modules/templates`     | 9     | Planned                  |
| History             | Supporting     | Operation history, snapshots                | `modules/history`       | 10    | Planned                  |
| Export              | Supporting     | PNG / JSON export                           | `modules/export`        | 10    | Planned                  |

## Shared kernel (`apps/api/src/shared/domain`)

| Building block       | Purpose                                                                                                                                            |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AggregateRoot<TId>` | Base for aggregate roots; collects domain events (`raise`), released once via `pullDomainEvents()` after commit                                    |
| `DomainEvent`        | `eventName` + `occurredAt`; concrete events are immutable classes per context                                                                      |
| `DomainException`    | Business-rule failure with `category` (`NOT_FOUND`, `FORBIDDEN`, `CONFLICT`, `VERSION_CONFLICT`, `RULE_VIOLATION`) and a machine-readable `reason` |
| `UserId`, `Email`    | Value objects shared by several contexts (moved from Identity in Phase 3)                                                                          |

## Shared enumerations (`@board/contracts`)

Already defined from the specification: `WorkspaceRole` (OWNER, ADMIN, MEMBER, GUEST), `BoardRole` (OWNER, EDITOR, COMMENTER, VIEWER),
`BoardVisibility` (PRIVATE, WORKSPACE, SHARED_LINK), `BoardStatus` (ACTIVE, ARCHIVED, DELETED), `CanvasElementType` (14 types,
spec 10.1), `CanvasOperationType` (10 operations, spec section 11).

## Contexts

_Each context gets a section when implemented: aggregates, entities, value objects, invariants, commands, queries, events._

### Identity and Access (`apps/api/src/modules/identity`)

**Aggregates**

- `User` — `id`, `email`, `displayName`, `passwordHash`, timestamps. Behaviour: `register`, `updateProfile` (no-op if unchanged),
  `changePassword`.
- `Session` — one signed-in device. Holds the current and previous refresh-token hash, `rotatedAt`, client metadata, expiry and
  revocation. Behaviour: `start`, `isActive(now)`, `rotate(...)` → `rotated | concurrent | reuse-detected`, `revoke(reason)` (once).

**Value objects:** `UserId`, `SessionId` (UUID brands), `Email` (trimmed, lower-cased, ≤ 254), `DisplayName` (1–64, no control
characters), `Password` (8–128, never serialized), `PasswordHash` (opaque, never serialized).

**Invariants**

- Email addresses are unique (case-insensitive); enforced by the domain check and the database unique index.
- Passwords are hashed with Argon2id; plain passwords and hashes never leave the identity module or appear in logs/JSON.
- Only the hash of a refresh token is stored; each refresh rotates it. A stale token outside the 15 s concurrency window
  revokes the session.
- A user can only list and revoke their own sessions (foreign ids → `SESSION_NOT_FOUND`).
- Changing the password revokes every other session of the user.

**Commands:** `RegisterUser` (also starts the first session), `LoginUser`, `RefreshSession`, `LogoutUser`, `UpdateUserProfile`,
`ChangePassword`, `RevokeSession`. **Queries:** `GetCurrentUser`, `GetUserSessions`.

**Events:** `UserRegistered`, `UserProfileUpdated`, `UserPasswordChanged`, `UserSessionRevoked` (reason: `LOGOUT`,
`REVOKED_BY_USER`, `PASSWORD_CHANGED`, `REFRESH_TOKEN_REUSE`). Published in-process after commit; no subscribers yet.

**Ports:** `PasswordHasher` (Argon2id), `AccessTokenService` (JWT HS256), `RefreshTokenCodec` (crypto random + SHA-256),
`SessionRevocationList` (Redis), repositories (Prisma), `TransactionManager` and `Clock` (shared).

**Deferred:** `RequestPasswordReset` / `ResetPassword` and `PasswordResetToken` — need email delivery (Phase 8).

### Workspaces (`apps/api/src/modules/workspaces`)

**Aggregates**

- `Workspace` — `id`, `name`, members (`userId`, `role`, `joinedAt`), `version`, soft delete. Behaviour: `create` (creator
  becomes OWNER), `rename`, `delete`, `assertCanInvite`, `join`, `changeMemberRole`, `removeMember`, `leave`,
  `transferOwnership` (previous owner becomes ADMIN).
- `WorkspaceInvitation` — separate aggregate: `email`, `role` (ADMIN/MEMBER/GUEST), `tokenHash`, `invitedBy`, `expiresAt`
  (7 days), accepted/revoked state. Behaviour: `create`, `isPending`, `accept` (only the invited address), `revoke`.

**Value objects:** `WorkspaceId`, `InvitationId`, `WorkspaceName` (trimmed, 1–80), `WorkspaceRole`
(`OWNER`, `ADMIN`, `MEMBER`, `GUEST`; assignable roles exclude OWNER), invitation token (random 32 B, stored as SHA-256 via
the `SecureTokens` port).

**Invariants**

- Exactly one OWNER; the owner role cannot be changed or removed, only transferred; the owner cannot leave.
- Only owners and admins manage members and invitations; only the owner manages administrators, deletes the workspace and
  transfers ownership.
- No duplicate memberships (domain check + composite primary key); invitations expire and are single-use.
- Non-members and deleted workspaces look identical (`WORKSPACE_NOT_FOUND`); a deleted workspace accepts no changes.
- Workspace deletion revokes board access immediately (no members → no access) and durably (outbox consumer deletes boards).
- Concurrent changes of the same workspace: optimistic `version` → `409 WORKSPACE_MODIFIED`.

**Commands:** `CreateWorkspace`, `RenameWorkspace`, `DeleteWorkspace`, `InviteWorkspaceMember`, `RevokeWorkspaceInvitation`,
`AcceptWorkspaceInvitation`, `ChangeWorkspaceMemberRole`, `RemoveWorkspaceMember` (= `LeaveWorkspace` when the actor is the
target), `TransferWorkspaceOwnership`. **Queries:** `GetUserWorkspaces`, `GetWorkspace`, `GetWorkspaceMembers`,
`GetWorkspaceInvitations`.

**Events** (outbox, `workspaces.*`): `workspace-created`, `workspace-renamed`, `workspace-deleted`, `member-invited`,
`member-joined`, `member-removed` (reason `REMOVED` / `LEFT`), `member-role-changed`, `ownership-transferred`.

**Published port:** `WorkspaceDirectory` (membership lookups for other modules; deleted workspaces are never returned).

### Boards (`apps/api/src/modules/boards`)

**Aggregate:** `Board` — metadata only (`id`, `workspaceId`, `ownerId`, `name`, `description`, `thumbnailUrl`, `visibility`,
`status`, `kind` (`WHITEBOARD` | `MIND_MAP`, set at creation and kept by `duplicate`, ADR-020), `version`, timestamps, `archivedAt`, `deletedAt`). Canvas elements are never loaded into it. Behaviour: `create`,
`update` (name/description/visibility with expected version), `archive`, `restore`, `delete`, `duplicate` (new id, copy
owned by the actor; explicit permissions are not copied).

**Value objects:** `BoardId`, `BoardName` (trimmed, 1–120), `BoardVisibility` (`PRIVATE`, `WORKSPACE`, `SHARED_LINK` =
workspace visibility + share links redeemable, ADR-018), `BoardStatus` (`ACTIVE`, `ARCHIVED`, `DELETED`).

**Policy:** `BoardAccessPolicy` (pure, spec section 12) resolves the caller's board role — board owner → OWNER; on
workspace-visible boards workspace owners/admins → OWNER, members → VIEWER (default viewer access), guests → none; private
boards → owner only — and maps it to permissions (`canView`, `canEdit`, `canComment`, `canManage`, `canDelete`). Archived
boards keep only view and lifecycle management; deleted boards grant nothing. **Explicit permissions** (`BoardPermission`,
spec 12): the board aggregate holds explicit roles (EDITOR, COMMENTER, VIEWER — never OWNER) of workspace members and
guests; the effective role is the stronger of the workspace-derived and the explicit role, also on private boards, and
never without workspace membership. `grantPermission` / `revokePermission` raise `BoardPermissionGranted` / `Changed` /
`Revoked` (outbox; Collaboration re-checks open connections). Managers (`canManage`) grant; the owner's access cannot be
changed; archived boards cannot be shared further, but access can still be removed. Permission changes do not bump the
metadata `version`. `grantAtLeast` (invitations, share links) never lowers a role and ignores the owner.

**Aggregates `BoardInvitation` and `ShareLink`** (spec 12, ADR-018): an invitation addresses an e-mail with a grantable
role, expires after 7 days and is accepted once, only by the addressee; a share link has a grantable role, an optional
expiry (1–365 days) and can be revoked. Both store only the SHA-256 of their token. Accepting/redeeming joins the user
to the workspace as a `GUEST` if needed (`WorkspaceEnrollment` port) and grants the role in the same transaction; links
are redeemable only on `SHARED_LINK` boards. Events: `boards.board-invitation-created|accepted`,
`boards.share-link-created|revoked`.

**Invariants**

- Each board belongs to a workspace; only non-guest members create or duplicate boards.
- Archived boards are read-only; deleted boards cannot be edited and are reported as not found.
- The metadata `version` is independent of the canvas revision; stale updates → `409 BOARD_VERSION_CONFLICT`.
- Favorites are per user and idempotent.
- Inaccessible boards are indistinguishable from missing ones (`BOARD_NOT_FOUND`).

**Commands:** `CreateBoard`, `UpdateBoard` (rename, description, visibility), `ChangeBoardLifecycle` (archive, restore,
delete), `DuplicateBoard`, `SetBoardFavorite` (add/remove). **Queries:** `GetBoard`, `ListBoards` (workspace boards, search,
favorites, recent).

**Events** (outbox, `boards.*`): `board-created`, `board-renamed`, `board-visibility-changed`, `board-duplicated`,
`board-archived`, `board-restored`, `board-deleted`.

**Consumers:** `workspaces.workspace-deleted` → all boards of the workspace become `DELETED` (idempotent).

**Published port:** `BoardContentCopierRegistry` (`BOARD_CONTENT_COPIERS`): a module registers a copier for a board
kind, and `DuplicateBoard` calls it in the duplicate's transaction (mind maps since MM4, ADR-020).

**Deferred:** duplicating canvas elements with new ids and remapped references — moved from Phase 5 to Phase 9:
image elements reference assets of the source board, so content is copied together with assets (ADR-010).

### Canvas (`apps/api/src/modules/canvas`) — Phase 5

Element contract in `@board/contracts` (`canvas/elements.ts`, `canvas/operations.ts`), shared by the editor and the API:

- Common properties from spec 10.3; `rotation` in degrees `[0, 360)` around the top-left corner.
- Discriminated union by `type` for the editable types: `STICKY_NOTE` (text, colours, font, alignment), `TEXT`,
  shapes `RECTANGLE` / `ELLIPSE` / `DIAMOND` / `TRIANGLE` (fill, stroke, border style and radius, text), and since
  Phase 4b `IMAGE` (asset id, original size, alt text), `LINK` (URL, title, description, site, preview asset, optional
  video embed `{ provider, videoId }`), `FREEHAND` (local points ≤ 5 000, colour, width, tension, `pen`/`highlighter`)
  and `CONNECTOR` (source/target ends — attached element + anchor, or a free point — `straight`, `orthogonal` or
  `curved` routing, style, per-end arrowheads — general, UML and ER crow's foot notations — and optional start/middle/end labels; lines and arrows are connectors), and since Phase 7 `FRAME` (title, background)
  and `GROUP` (no properties; box = bounds of its members). See ADR-017.
- Groups and frames: members reference their container through `parentId` and keep board-space coordinates; frames are
  top-level, groups may be nested (depth ≤ 16) and sit inside a frame; deleting a container deletes its members.
- `ENTITY` (ER diagrams, since Phase 8b.3): name, colours, font size and an ordered list of `columns`, each with a stable
  `id` (≤ 32 chars), name, type text, and `pk` / `fk` flags. The height is derived from the number of rows and is
  recomputed by the editor; the entity is one element, so its columns are properties, not elements.
- `FINAL_STATE` (UML state diagrams, since Phase 8b.4): a shape (shape properties) drawn as a bullseye — the ring takes
  the fill and stroke, the inner dot the stroke colour. Other state diagram symbols are presets of existing shapes.
- `UML_CLASS` (UML class diagrams, since Phase 8b.4): name, optional `stereotype` (drawn as «…»), `abstract` flag, and
  two ordered member lists, `attributes` and `methods`, each member with a stable `id` (≤ 32 chars, unique across both
  lists), free `text` (never parsed) and a `static` flag. Like an entity, the height is derived from the rows (and the
  stereotype line) and the class is never rotated; connectors attach to its sides only.
- BPMN shapes (since Phase 8b.5): `INTERMEDIATE_EVENT` (double ring) and the gateways `GATEWAY_EXCLUSIVE` (×),
  `GATEWAY_PARALLEL` (+) and `GATEWAY_INCLUSIVE` (○) are shapes with shape properties; tasks and start / end events
  are presets of existing shapes.
- A **pool** is a `FRAME` whose properties carry `lanes`: 1–50 lanes `{ id, name, size }` stacked top to bottom,
  where `size` is a relative weight (lane heights are the frame height split by the weights). Everything else is the
  frame's: membership (elements inside belong to the pool, not to a lane), moving, cascading delete. A frame without
  `lanes` is a plain frame.
- `LIFELINE` (UML sequence diagrams, since Phase 8b.4): a participant — `name`, head `kind` (`object` box or `actor`
  stick figure), header colour, stroke / text colours, font size, and `activations`: up to 100 bars
  `{ id, top, height ≥ 8 }` in local offsets on the dashed line. Resizable in width and height, never rotated.
- Connector endpoints may carry an optional `columnId` that names a row of the attached `ENTITY`; the editor resolves
  the attachment point from the row and falls back to the entity side when the column no longer exists. A
  sequence message is a connector whose ends carry `lifelineY` — the height on the attached `LIFELINE`, measured from
  its top; the editor keeps the end on the line (clamped below the head and above the bottom), on a bar's edge when
  the height falls inside an activation, so messages follow a lifeline that moves.
- Connector rules: never attached to another connector, and never attached to itself — except an `ENTITY`, whose
  two ends may attach to two different columns (`columnId`s must differ), and a `LIFELINE`, whose two ends may attach
  at two heights at least 1 apart (a self-message); the contract enforces this and the API domain rule rejects a
  same-element connector whose element is neither an `ENTITY` nor a `LIFELINE`; the box is the bounding box of its ends, kept in
  sync with the connected elements; deleting an element deletes its connectors (cascade policy, spec 10.13);
  duplicating elements remaps connectors between duplicated elements to the copies.
- Rules from spec 10.13 enforced by the schema: finite coordinates within ±1,000,000, positive sizes with type-specific
  minimums (`ELEMENT_MIN_SIZE`), opacity in `[0, 1]`, alphanumeric order keys, properties validated per type.

Backend (ADR-009, ADR-010):

- **Aggregate `CanvasElement`** (one per element — the canvas is not an aggregate, spec 10.2): `create`, `change`
  (move/resize/rotate/reorder/properties/lock), `delete`, `deleteByCascade`, `restoreDeleted`. Every change checks the
  expected version and increments `version`; deleted elements cannot be modified; a locked element accepts only being
  unlocked; geometry, opacity and order key are validated; an element cannot be its own parent. Rules that need other
  elements (parent type, nested frames, cycles, depth) are checked by the domain function `hierarchyViolation` for the
  final state of each batch.
- **Port `ElementTypeRules`** (domain) — properties validation and minimum sizes per type, implemented in infrastructure
  with the shared Zod schemas, so the domain stays framework-free. Limits mirrored in the domain are checked against the
  contracts by a unit test.
- **Command `ApplyBoardOperationsCommand`** (ApplyCanvasOperationsCommand in spec 10.10): row lock on the board's canvas
  state, idempotency by `(board, operationId)`, operations in order, cascade deletion of connectors and of the members of
  deleted groups/frames (locked elements only through the cascade), connector ends and parents must be live elements of
  the same board, one revision per batch, journal entry; conflicts → `CanvasConflictException` with the
  authoritative states.
- **Queries** `GetCanvasSnapshotQuery`, `GetCanvasChangesQuery` (read model, `REPEATABLE READ`), `GetCanvasRevisionQuery`.
- **Event** `CanvasOperationsAppliedEvent` (spec 10.12 CanvasOperationsApplied), published in-process after commit.
- Not yet: per-element commands from spec 10.10 as separate classes (they are operation types of the batch),
  group/align/distribute (Phase 7), copying content when duplicating a board
  (Phase 9).

### Collaboration (`apps/api/src/modules/collaboration`) — Phase 6

Transient collaboration state only (spec 11); canvas changes always go through the Canvas commands.

- **Gateway `BoardGateway`** (presentation, thin): handshake authentication through `SessionAuthenticator` (Identity
  port), Zod validation, per-connection token buckets, dispatch to `ApplyBoardOperationsCommand`,
  `GetCanvasChangesQuery`, `GetCanvasRevisionQuery` and `CollaborationService`.
- **`CollaborationService`** (application): board room authorization (active session + `BoardDirectory`), presence
  (`PresenceStore` port → Redis with TTL), selections, and `revalidate` — re-checks open connections after permission
  changes (outbox events of Boards and Workspaces) and revokes or updates their access.
- **`BroadcastCommittedOperations`** listens to `CanvasOperationsAppliedEvent` (published by the Canvas handler after
  commit) and emits `board:operation:committed` to the room.
- Domain: `presenceColor` (stable colour per user), `TokenBucket`, exceptions (`BOARD_NOT_FOUND`, `SESSION_ENDED`,
  `NOT_IN_BOARD_ROOM`).

### Mindmaps (`apps/api/src/modules/mindmaps`) — Phase 8c (ADR-020)

Content of `MIND_MAP` boards. Access follows the board through `BoardDirectory` (`MindMapAccess`, like `CanvasAccess`):
view for snapshots, changes and the own view state, edit for operations; whiteboards are rejected
(`WRONG_BOARD_KIND`). COMMENTER acts as VIEWER: comments exist only on whiteboards (Phase 8.3), so the role has no effect on
mind maps.

**Aggregates:**

- `MindMap` (per board) — `layout` (`MAP`, `LOGIC_RIGHT`, `LOGIC_LEFT`, `ORG_DOWN`, `TREE`), appearance (`theme`,
  `branchColoring`, `lineStyle` — MM2), settings `version`, board-level `revision`. Behaviour: `initial`,
  `changes(changes)` (whether anything differs), `update(changes, expectedVersion)`, `advanceRevision` (one revision
  per committed batch).
- `Topic` — `parentId`, `orderKey` (fractional index), `side` (`LEFT` | `RIGHT`, root children only), `title` (plain
  text, ≤ 2 000 characters), content (MM2): `note` (Markdown), `markers`, `labels`, `hyperlink`, `image`
  (`{ assetId, width }`), `style` (overrides of the theme), `version`, `deletedAt`. `isRoot` is `id === boardId`.
  Structure (MM3): `summaryId` (topic of a summary), `floatingPosition` (floating topics: no parent, not the root).
  Behaviour: `create`, `changes(changes)`, `update(changes)` (`rename` delegates to it), `attach`, `detach`, `delete`,
  `undelete`, `requireVersion`; the root cannot be deleted, moved or detached (`ROOT_TOPIC_IMMUTABLE`), a summary topic
  stays under its summary's parent (`SUMMARY_TOPIC_FIXED`).
- `Relationship` (MM3) — `fromTopicId`, `toTopicId` (two different live topics of the map), `label`, `controls`,
  `startArrow`, `endArrow`, `version`, `deletedAt`. At most 1 000 live per map (`RELATIONSHIP_LIMIT_EXCEEDED`).
- `TopicRange` (MM3) — a boundary (`title`) or summary (`topicId`) over `memberIds` of `parentTopicId`, kept as a
  contiguous run of live ordinary children (`normalizeRange`, see the range rule below); `version`, `deletedAt`. Stored
  in `mind_map_ranges` (`kind` `BOUNDARY` | `SUMMARY`).

**Domain service:** `TopicTree` (pure) — `resolveParent` (nearest live ancestor of a requested parent, for
re-attachment), `createsCycle`, `sideFor`.

**Invariants**

- Exactly one root per map, id = board id; a map is never empty (virtual root "Central Topic" before the first commit).
- No cycles; a move that would create one is skipped and reported (`MOVE_REJECTED`), the rest of the batch commits.
- Adding, moving or reordering children does not change the parent's version; an add or move under a deleted parent
  is re-attached to the nearest surviving ancestor (`REATTACHED`).
- Deleting a topic soft-deletes its subtree, the relationships touching it and the summary of a deleted summary topic;
  `RESTORE_TOPIC` restores it (undo; a summary topic comes back with its summary, never re-attached).
- Range rule: after any add, move, delete or restore of a child, the parent's ranges are normalised at the end of the
  batch (`RANGE_NORMALISED`) or deleted when empty. A newcomer is a topic that became a child of the parent in the
  batch (added — insert parent included —, moved in from another parent or from floating, restored). First, a
  newcomer that now wraps a member (insert parent, S12b) or whose parent before the batch was a member that has left
  the range parent (unwrap, the undo of insert parent, S12c) takes that member's place; next, a newcomer that sits
  strictly between two members joins the range (Enter on a member keeps the range and adds the new sibling); then the
  range keeps its longest contiguous run of live ordinary children, the first run winning a tie. Reordering an
  existing sibling into a range and members leaving shrink it to the still-contiguous part. A range add or a member
  update is normalised immediately, without newcomers (`RANGE_INVALID` when nothing is left). Restoring a range whose
  parent is deleted restores nothing (reported unchanged, `RANGE_NORMALISED`).
- At most 10 000 live topics per map (`TOPIC_LIMIT_EXCEEDED`); batches of at most 200 operations, atomic and
  idempotent by `operationId`; a stale `expectedVersion` rejects the whole batch (`VERSION_CONFLICT`).
- Folding is per-user view state (`collapsed` topic ids), not document content: unversioned, outside the journal and
  undo history, allowed for viewers and on archived maps.
- An update equal to the stored values is a no-op (no version bump). A topic holds at most one marker per marker
  group and at most 10 unique labels; a topic image must be a `READY` asset of the same board, or one a live topic of
  the same map already shows (ruling P9: copies inside a duplicated map) (`ASSET_NOT_USABLE`, checked through the
  `ASSET_DIRECTORY` port implemented by the Assets module).

**Commands:** `ApplyMindMapOperations`, `SaveMindMapViewState`. **Queries:** `GetMindMapSnapshot`,
`GetMindMapChanges`, `GetMindMapViewState`.

**Events:** `MindMapOperationsAppliedEvent` (in-process, after commit; for the later live co-editing step — the
journal `mind_map_operations` is the durable record).

**Client side:** `@board/mindmap-engine` (pure TS) builds the tree, orders siblings, computes the layouts (five
kinds, three line styles), resolves themes and topic styles (`resolveTopicStyle`, `branchIndexOf` for branch colours),
searches topics (`searchTopics`: title, note and labels, ignoring case and diacritics) and implements structure edits
and spatial navigation; the server stores the tree, the topic content and the map settings. Search unfolds folded
branches locally only (never saved as view state) until the search closes, unless the user edits inside them.
Structure (MM3) on the client: the engine lays out floating subtrees at their positions, boundaries around their
members (nested boundaries grow over inner ones; boundaries take no layout space), summary brackets with the summary
topic beside the last member, and relationship curves (an end hidden by folding is drawn, dashed, to its nearest
visible ancestor). `addBoundary` / `addSummary` take the selected contiguous siblings (on a `MAP` root, siblings on one
side only), `detach` / `attach` / `addFloating` / `moveFloating` edit floating topics, and keyboard navigation reaches a
summary topic from the end of its last member's branch. The web client applies the same range rule locally and batches
structure edits so a range add whose parent gains, loses or reorders children through `MOVE_TOPIC` in the same batch
waits for the next batch: the server normalises a range add on arrival, before the batch's later moves, which would
drop members the moves bring in; a new floating topic is sent as `ADD_TOPIC` under the root plus `MOVE_TOPIC`
detaching it, in one batch. The relationship tool, the label / title being edited and the structure selection are
local UI state, not undo history.

**MM4 (views and exchange):** duplicating a mind-map board copies its live content through the boards module's
content-copier port (`BoardContentCopierRegistry`, `CopyMindMapContent` registered for `MIND_MAP`, same transaction as
the board copy; new ids, the copy starts at revision 1 with one `COPY` journal entry; images keep the source's asset
references). Branch copy / paste and Markdown import / export are pure functions of `@board/mindmap-engine`
(`serializeBranches`, `instantiateBranches`, `importOutline`, `exportMarkdown`); the web client turns them into one
undoable edit. Focus and zen are local UI state, never saved or undone (ADR-020, MM4 addendum).

### Comments (`apps/api/src/modules/comments`) — Phase 8.3

Discussion threads pinned to a whiteboard element or point. Mind maps are rejected (`COMMENTS_NOT_SUPPORTED`).

**Aggregate `CommentThread`** (root; owns `Comment` entities): `boardId`, optional `elementId` with an offset `x/y` (board
coordinates without an element), `status` OPEN/RESOLVED, `detachedX/Y`, `version`. Comment bodies are plain text of 1–5000
characters (trimmed); mentions are `<@userId>` tokens kept in the body and a `CommentMention` row per mentioned user.
Rules:

- Creating a thread and replying need comment access (EDITOR, COMMENTER, or the owner); resolving, reopening and reading need
  the same (reading: view). Only the author edits a comment. The author or a board manager deletes it
  (`canManage` reuses `BoardAccessPolicy.canManage`, so on PRIVATE boards workspace owners/admins who do not manage the board
  cannot delete other people's comments). Archived boards are read-only (`BOARD_READ_ONLY`).
- Mentions of users who cannot view the board are dropped when the comment is written or edited.
- Deleting a comment keeps it as a placeholder; when no live comment remains the whole thread is deleted.
- Replying to a RESOLVED thread is allowed and does not reopen it.
- Reply participants are the thread creator and authors of live comments. A user who was only mentioned is not a participant.
- Deleting a canvas element stores the pin position in `detachedX/Y` (handler on `CanvasOperationsAppliedEvent`); restoring
  the element clears it.
- Every change increments `version`; concurrent writes to one thread are retried (4 attempts), then `VERSION_CONFLICT`.

**Events** (outbox): `comments.comment-thread-created`, `comment-added` (carries mentioned users and reply participants,
filtered to viewers), `comment-edited` (newly mentioned users), `comment-thread-deleted`. After every committed write an
in-process `CommentThreadChangedEvent` makes the Collaboration module broadcast the thread. The Notifications module
consumes the outbox events: `USER_MENTION` for newly mentioned users and `COMMENT_REPLY` for reply participants (the actor
is never notified, recipients must still be able to view the board); notifications about a thread are deleted with it.
`BoardAccessSummary` gained `canManage`/`archived` and the shared port lists board viewers (used for mention filtering and
`mentionable-users`).

### Assets (`apps/api/src/modules/assets`) — images and link previews (ADR-013)

**Aggregate:** `Asset` — `workspaceId`, `boardId`, `uploadedBy`, `storageKey` (from ids), sanitized `originalFileName`,
`mimeType`, `size`, `width`, `height`, `checksum`, `status` (`PENDING` → `READY`). Behaviour: `request` (type and size
rules), `complete(inspection)` (detected type must equal the declared one; ≤ 10 000 px per side, ≤ 50 MP),
`createVerified` (server-fetched preview pictures), `isAbandoned` (pending > 1 h).

**Rules:** PNG, JPEG, WebP, GIF only; ≤ 10 MB; workspace quota (pending uploads count); access follows the asset's board
(`BoardDirectory`): view to download, edit to upload or delete; assets are never served through another workspace.

**Commands:** `RequestAssetUpload`, `CompleteAssetUpload`, `DeleteAsset`, `CleanupAbandonedUploads`,
`CreateLinkPreview`. **Queries:** `GetAsset`, `GetAssetDownloadUrl`.

**Deferred (Phase 9 / with persistence):** `GetWorkspaceAssets`, cleanup of unreferenced assets, SVG/PDF.
