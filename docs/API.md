# REST API

> Living document. Interactive documentation: `/api/docs` (Swagger UI) and `/api/docs-json` (OpenAPI) in non-production environments.

## Conventions

- Base path `/api`; business endpoints are versioned: `/api/v1/...`. Health endpoints are version-neutral.
- JSON request and response bodies; unknown properties are rejected (`ValidationPipe` with `whitelist` + `forbidNonWhitelisted`).
- Every response carries `x-request-id` (reused from Nginx or generated) for log correlation.
- Cursor pagination: `?cursor=<opaque>&limit=<1..100>` → `{ items, nextCursor }` (`CursorPageQuerySchema` in `@board/contracts`).
- Board revisions are decimal strings (BigInt-safe).

## Errors

All errors use the `ErrorResponse` contract from `@board/contracts`:

```json
{
  "code": "VERSION_CONFLICT",
  "reason": "ELEMENT_VERSION_CONFLICT",
  "message": "Element was modified",
  "details": [{ "path": "name", "message": "name must be a string" }],
  "correlationId": "4f0c…"
}
```

| `code`              | HTTP      | Meaning                                          |
| ------------------- | --------- | ------------------------------------------------ |
| `VALIDATION_FAILED` | 400 / 422 | Invalid input or violated business rule          |
| `UNAUTHENTICATED`   | 401       | Missing or invalid credentials                   |
| `FORBIDDEN`         | 403       | Authenticated but not allowed                    |
| `NOT_FOUND`         | 404       | Resource does not exist (or is not visible)      |
| `CONFLICT`          | 409       | State conflict                                   |
| `VERSION_CONFLICT`  | 409       | Optimistic concurrency failure (spec section 20) |
| `PAYLOAD_TOO_LARGE` | 413       | Request too large                                |
| `RATE_LIMITED`      | 429       | Too many requests                                |
| `INTERNAL_ERROR`    | 500       | Unexpected error (details are never exposed)     |

`reason` is an optional, domain-specific code (e.g. `BOARD_NOT_FOUND`).

## Authentication

Browser clients use the HttpOnly session cookies set by `register`, `login` and `refresh` (ADR-014):

| Cookie       | Content                                                        | Flags                                                |
| ------------ | -------------------------------------------------------------- | ---------------------------------------------------- |
| `board_at`   | Access JWT (HS256, 15 min)                                     | HttpOnly, SameSite=Lax, Path=/, Secure in production |
| `board_rt`   | Refresh token `<sessionId>.<secret>` (30 days, rotated on use) | HttpOnly, SameSite=Lax, Path=/, Secure in production |
| `board_csrf` | CSRF token                                                     | readable by JavaScript, SameSite=Lax, Path=/         |

- Every route requires authentication unless marked public.
- State-changing requests with cookies must send `X-CSRF-Token: <board_csrf>`; a present `Origin` must equal `WEB_URL`.
- Tools and tests may use `Authorization: Bearer <access token>` without cookies (exempt from CSRF).
- Rate limits per client IP: 300 req/min overall, 10 req/min for login and registration (configurable). Exceeding returns `429 RATE_LIMITED`.

## Endpoints

| Method | Path                                                            | Description                                                                                                                                                                                                                                          | Auth                      | Status                                      |
| ------ | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | ------------------------------------------- |
| GET    | `/api/health/live`                                              | Liveness — process is running                                                                                                                                                                                                                        | public                    | Done                                        |
| GET    | `/api/health/ready`                                             | Readiness — PostgreSQL and Redis reachable; 503 otherwise                                                                                                                                                                                            | public                    | Done                                        |
| GET    | `/api/v1/auth/csrf`                                             | Issue (or return) the CSRF token cookie → `{ csrfToken }`                                                                                                                                                                                            | public                    | Done                                        |
| POST   | `/api/v1/auth/register`                                         | Create an account and sign in → `201 { user }` + cookies; `409 EMAIL_ALREADY_TAKEN`                                                                                                                                                                  | public, strict rate limit | Done                                        |
| POST   | `/api/v1/auth/login`                                            | Sign in → `{ user }` + cookies; `401 INVALID_CREDENTIALS`                                                                                                                                                                                            | public, strict rate limit | Done                                        |
| POST   | `/api/v1/auth/refresh`                                          | Rotate the refresh token → `{ user }` + cookies; `401 INVALID_REFRESH_TOKEN` / `REFRESH_TOKEN_ROTATED`                                                                                                                                               | refresh cookie            | Done                                        |
| POST   | `/api/v1/auth/logout`                                           | Revoke the current session, clear cookies → `204` (idempotent)                                                                                                                                                                                       | public                    | Done                                        |
| GET    | `/api/v1/users/me`                                              | Current user profile                                                                                                                                                                                                                                 | required                  | Done                                        |
| PATCH  | `/api/v1/users/me`                                              | Update `displayName`                                                                                                                                                                                                                                 | required                  | Done                                        |
| POST   | `/api/v1/users/me/password`                                     | Change password (`currentPassword`, `newPassword`); signs out other sessions → `204`                                                                                                                                                                 | required                  | Done                                        |
| GET    | `/api/v1/users/me/sessions`                                     | Active sessions `{ items: Session[] }` with `current` flag                                                                                                                                                                                           | required                  | Done                                        |
| DELETE | `/api/v1/users/me/sessions/:sessionId`                          | Revoke one of the user's sessions → `204`; `404` for foreign/unknown ids                                                                                                                                                                             | required                  | Done                                        |
| GET    | `/api/v1/workspaces`                                            | Caller's workspaces `{ items: Workspace[] }` (with `role`, `memberCount`)                                                                                                                                                                            | required                  | Done                                        |
| POST   | `/api/v1/workspaces`                                            | Create a workspace (`name`); the caller becomes OWNER → `201`                                                                                                                                                                                        | required                  | Done                                        |
| GET    | `/api/v1/workspaces/:workspaceId`                               | Workspace details; `404 WORKSPACE_NOT_FOUND` for non-members                                                                                                                                                                                         | required                  | Done                                        |
| PATCH  | `/api/v1/workspaces/:workspaceId`                               | Rename (`name`) — owners and admins                                                                                                                                                                                                                  | required                  | Done                                        |
| DELETE | `/api/v1/workspaces/:workspaceId`                               | Delete — owner only → `204`; its boards become inaccessible at once and DELETED via the outbox                                                                                                                                                       | required                  | Done                                        |
| GET    | `/api/v1/workspaces/:workspaceId/members`                       | Members with email and display name                                                                                                                                                                                                                  | required                  | Done                                        |
| PATCH  | `/api/v1/workspaces/:workspaceId/members/:userId`               | Change role (`ADMIN`/`MEMBER`/`GUEST`) → `204`; only the owner manages admins; `OWNER_ROLE_IMMUTABLE`                                                                                                                                                | required                  | Done                                        |
| DELETE | `/api/v1/workspaces/:workspaceId/members/:userId`               | Remove a member, or leave when `:userId` is the caller → `204`; `OWNER_CANNOT_LEAVE`                                                                                                                                                                 | required                  | Done                                        |
| POST   | `/api/v1/workspaces/:workspaceId/ownership`                     | Transfer ownership (`userId`) → `204`; previous owner becomes ADMIN (not in spec section 20)                                                                                                                                                         | required                  | Done                                        |
| GET    | `/api/v1/workspaces/:workspaceId/invitations`                   | Pending invitations — owners and admins                                                                                                                                                                                                              | required                  | Done                                        |
| POST   | `/api/v1/workspaces/:workspaceId/invitations`                   | Invite (`email`, `role`) → `201 { invitation, token }`; the token is shown once (no e-mail in MVP); expires in 7 days                                                                                                                                | required                  | Done                                        |
| DELETE | `/api/v1/workspaces/:workspaceId/invitations/:invitationId`     | Revoke a pending invitation → `204` (not in spec section 20)                                                                                                                                                                                         | required                  | Done                                        |
| POST   | `/api/v1/invitations/:token/accept`                             | Accept → `{ workspaceId }`; only the invited e-mail address; `INVITATION_EXPIRED`, `INVITATION_EMAIL_MISMATCH`, `ALREADY_WORKSPACE_MEMBER`                                                                                                           | required                  | Done                                        |
| POST   | `/api/v1/invitations/by-id/:invitationId/accept`                | Same, from an in-app notification → `200 { workspaceId }`; same errors as the token route (e-mail must match)                                                                                                                                        | required                  | Done (8.2)                                  |
| GET    | `/api/v1/workspaces/:workspaceId/boards`                        | Boards of a workspace visible to the caller; `?query=&status=ACTIVE                                                                                                                                                                                  | ARCHIVED`                 | required                                    | Done     |
| POST   | `/api/v1/workspaces/:workspaceId/boards`                        | Create (`name`, `description?`, `visibility?` = `WORKSPACE`, `kind?` = `WHITEBOARD` \| `MIND_MAP`, immutable, ADR-020) → `201`; guests cannot create; `SHARED_LINK` = workspace + share links (ADR-018)                                              | required                  | Done                                        |
| GET    | `/api/v1/boards`                                                | Search across workspaces: `?query=&status=&scope=all                                                                                                                                                                                                 | favorites                 | recent` (recent = 12 most recently updated) | required | Done |
| GET    | `/api/v1/boards/:boardId`                                       | Board with the caller's `role`, `permissions` and `isFavorite`; `404 BOARD_NOT_FOUND` without access                                                                                                                                                 | required                  | Done                                        |
| PATCH  | `/api/v1/boards/:boardId`                                       | Update `name` / `description` / `visibility` with `expectedVersion` (manage permission); `409 BOARD_VERSION_CONFLICT`, `BOARD_ARCHIVED`                                                                                                              | required                  | Done                                        |
| DELETE | `/api/v1/boards/:boardId`                                       | Soft delete → `204` (delete permission)                                                                                                                                                                                                              | required                  | Done                                        |
| POST   | `/api/v1/boards/:boardId/archive`                               | Archive (read-only) → board (manage permission)                                                                                                                                                                                                      | required                  | Done                                        |
| POST   | `/api/v1/boards/:boardId/restore`                               | Restore an archived board → board (manage permission)                                                                                                                                                                                                | required                  | Done                                        |
| POST   | `/api/v1/boards/:boardId/duplicate`                             | Copy into the same workspace (`name?`) — any viewer except guests; caller becomes owner → `201`; elements are copied from Phase 5; mind maps: live content as one snapshot (revision 1, root id = copy id, journal `COPY`)                           | required                  | Done                                        |
| POST   | `/api/v1/boards/:boardId/favorite`                              | Add to the caller's favorites → `204` (idempotent)                                                                                                                                                                                                   | required                  | Done                                        |
| DELETE | `/api/v1/boards/:boardId/favorite`                              | Remove from favorites → `204` (idempotent)                                                                                                                                                                                                           | required                  | Done                                        |
| GET    | `/api/v1/boards/:boardId/permissions`                           | Owner and explicit permissions → `BoardAccessList { items: [{ userId, displayName, email, role, source, grantedAt }] }`; anyone who can view the board                                                                                               | required                  | Done (spec 12)                              |
| POST   | `/api/v1/boards/:boardId/permissions`                           | Grant (or change) a role `{ userId, role: EDITOR \| COMMENTER \| VIEWER }` → `201 BoardAccessList`; managers only; `TARGET_NOT_WORKSPACE_MEMBER`, `OWNER_PERMISSION_IMMUTABLE` (422)                                                                 | required                  | Done (spec 12)                              |
| PATCH  | `/api/v1/boards/:boardId/permissions/:userId`                   | Change an existing role `{ role }` → `BoardAccessList`; `404 BOARD_PERMISSION_NOT_FOUND`                                                                                                                                                             | required                  | Done (spec 12)                              |
| DELETE | `/api/v1/boards/:boardId/permissions/:userId`                   | Remove the explicit role → `204` (workspace default access remains)                                                                                                                                                                                  | required                  | Done (spec 12)                              |
| GET    | `/api/v1/boards/:boardId/invitations`                           | Pending board invitations; managers only                                                                                                                                                                                                             | required                  | Done (spec 12)                              |
| POST   | `/api/v1/boards/:boardId/invitations`                           | Invite `{ email, role }` → `201 { invitation, token }` (token shown once, 7 days); re-inviting revokes the earlier one; `OWNER_PERMISSION_IMMUTABLE` for the owner's address                                                                         | required                  | Done (spec 12)                              |
| DELETE | `/api/v1/boards/:boardId/invitations/:invitationId`             | Revoke a pending invitation → `204`                                                                                                                                                                                                                  | required                  | Done (spec 12)                              |
| POST   | `/api/v1/board-invitations/:token/accept`                       | Accept → `{ boardId }`; addressee only; outsiders join the workspace as guests; `BOARD_INVITATION_NOT_FOUND`/`_EXPIRED`/`_EMAIL_MISMATCH`                                                                                                            | required                  | Done (spec 12)                              |
| POST   | `/api/v1/board-invitations/by-id/:invitationId/accept`          | Same, from an in-app notification (e-mail must match)                                                                                                                                                                                                | required                  | Done (spec 12)                              |
| GET    | `/api/v1/boards/:boardId/share-links`                           | Active share links; managers only                                                                                                                                                                                                                    | required                  | Done (spec 12)                              |
| POST   | `/api/v1/boards/:boardId/share-links`                           | Create `{ role, expiresInDays? (1–365, null = never) }` → `201 { link, token }` (token shown once)                                                                                                                                                   | required                  | Done (spec 12)                              |
| DELETE | `/api/v1/boards/:boardId/share-links/:linkId`                   | Revoke → `204`; joined users keep their permission (ADR-018)                                                                                                                                                                                         | required                  | Done (spec 12)                              |
| GET    | `/api/v1/share-links/:token`                                    | Preview `{ boardId, boardName, role, expiresAt, currentRole }`; `404 SHARE_LINK_NOT_FOUND` (unknown/expired/revoked), `422 LINK_SHARING_DISABLED`                                                                                                    | required                  | Done (spec 12)                              |
| POST   | `/api/v1/share-links/:token/join`                               | Join → `{ boardId }`; grants at least the link role, guest membership if needed                                                                                                                                                                      | required                  | Done (spec 12)                              |
| GET    | `/api/v1/notifications?cursor=&limit=&unreadOnly=`              | The caller's notifications, newest first → `NotificationList { items, nextCursor }` (`limit` 1–50, default 20; `cursor` = previous `nextCursor`); only the caller's own                                                                              | required                  | Done (8.2)                                  |
| GET    | `/api/v1/notifications/unread-count`                            | `{ count }`                                                                                                                                                                                                                                          | required                  | Done (8.2)                                  |
| PATCH  | `/api/v1/notifications/:notificationId/read`                    | Mark one as read → `204` (idempotent); another user's or unknown id → `404`                                                                                                                                                                          | required                  | Done (8.2)                                  |
| POST   | `/api/v1/notifications/read-all`                                | Mark all as read → `204`                                                                                                                                                                                                                             | required                  | Done (8.2)                                  |
| DELETE | `/api/v1/notifications/:notificationId`                         | Delete one → `204`; another user's or unknown id → `404` (not in spec section 20)                                                                                                                                                                    | required                  | Done (8.2)                                  |
| POST   | `/api/v1/assets/uploads`                                        | Request an image upload (`boardId`, `fileName`, `mimeType` PNG/JPEG/WebP/GIF, `size` ≤ 10 MB) → `201 { assetId, upload: { url, fields }, expiresAt }` (presigned POST); board editors only; `STORAGE_QUOTA_EXCEEDED`                                 | required                  | Done (ADR-013)                              |
| POST   | `/api/v1/assets/:assetId/complete`                              | Verify the stored file (detected type, dimensions, checksum) → `Asset` (`READY`); `INVALID_FILE_CONTENT`, `IMAGE_DIMENSIONS_EXCEEDED`, `UPLOAD_NOT_FOUND`                                                                                            | required                  | Done (ADR-013)                              |
| GET    | `/api/v1/assets/:assetId`                                       | Asset metadata; `404 ASSET_NOT_FOUND` without view access to its board                                                                                                                                                                               | required                  | Done (ADR-013)                              |
| GET    | `/api/v1/assets/:assetId/content`                               | `302` to a presigned download URL under `/storage/` (stable for an hour)                                                                                                                                                                             | required                  | Done (ADR-013)                              |
| DELETE | `/api/v1/assets/:assetId`                                       | Delete the asset and its file → `204`; board editors only                                                                                                                                                                                            | required                  | Done (ADR-013)                              |
| POST   | `/api/v1/boards/:boardId/link-previews`                         | Link card metadata for `url` → `{ url, title, description, siteName, imageAssetId, embed }`; video links (YouTube, Vimeo, Loom) include `embed`; `URL_NOT_ALLOWED` for private addresses; editors only                                               | required                  | Done (ADR-013)                              |
| GET    | `/api/v1/boards/:boardId/canvas`                                | Snapshot → `CanvasSnapshot { boardId, revision, elements }` (live elements at one revision, ordered by order key); viewers too                                                                                                                       | required                  | Done (ADR-010)                              |
| POST   | `/api/v1/boards/:boardId/operations`                            | Commit a `BoardOperationRequest` (≤ 200 operations, atomic, idempotent by `operationId`) → `200 BoardOperationResult { operationId, revision, elements, duplicate }`; `409 VERSION_CONFLICT` with `conflicts` (authoritative states); editors only   | required                  | Done (ADR-009, ADR-010)                     |
| GET    | `/api/v1/boards/:boardId/operations?afterRevision=&limit=`      | Committed batches after a revision, in order → `CanvasChangesResponse { revision, operations, hasMore }` (limit ≤ 500)                                                                                                                               | required                  | Done (ADR-010)                              |
| GET    | `/api/v1/boards/:boardId/mindmap`                               | Snapshot → `MindMapSnapshot { boardId, revision, topics, settings }` (live topics; before the first commit a virtual root "Central Topic" with id = board id); viewers too; `409 WRONG_BOARD_KIND` for whiteboards                                   | required                  | Done (ADR-020)                              |
| POST   | `/api/v1/boards/:boardId/mindmap/operations`                    | Commit a `MindMapOperationRequest` (≤ 200 operations, atomic, idempotent by `operationId`) → `200 MindMapOperationResult { operationId, revision, topics, settings, resolutions, duplicate }`; `409 VERSION_CONFLICT` with `conflicts`; editors only | required                  | Done (ADR-020)                              |
| GET    | `/api/v1/boards/:boardId/mindmap/changes?afterRevision=&limit=` | Committed batches after a revision, in order → `MindMapChangesResponse { boardId, revision, operations, hasMore }` (limit ≤ 500)                                                                                                                     | required                  | Done (ADR-020)                              |
| GET    | `/api/v1/boards/:boardId/mindmap/view`                          | The caller's own view state → `MindMapViewState { collapsed }`; viewers too                                                                                                                                                                          | required                  | Done (ADR-020)                              |
| PUT    | `/api/v1/boards/:boardId/mindmap/view`                          | Save the caller's folding `{ collapsed }` → `204` (unknown ids dropped; not versioned or journaled); viewers and archived maps too                                                                                                                   | required                  | Done (ADR-020)                              |

Board access follows `BoardAccessPolicy` (spec section 12): the board owner and workspace owners/admins get OWNER on
workspace-visible boards, members VIEWER, guests nothing; private boards are visible only to their owner. Archived boards are
read-only (only restore/delete). Responses never reveal boards or workspaces the caller cannot see (`404`).

Canvas operations: every operation on an existing element carries `expectedVersion`; the actor always comes from the
session. Reasons: `ELEMENT_VERSION_CONFLICT` (409, body adds `conflicts: [{ elementId, element | null }]`, nothing was
applied), `OPERATION_ID_REUSED` (409), `ELEMENT_ID_TAKEN` (409), `ELEMENT_LOCKED`, `INVALID_ELEMENT`,
`INVALID_PARENT`, `BOARD_MISMATCH` (422), `BOARD_PERMISSION_DENIED` (403). JSON bodies may be up to 2 MB.
Groups and frames (ADR-017): `UPDATE_ELEMENT` may change `parentId`; the parent must be a live `GROUP` or `FRAME` of the
board (a deleted or unknown parent is a version conflict), frames are never nested and cycles are rejected
(`INVALID_PARENT`). Deleting a container also deletes its members and their connectors — the result lists every
affected element.
Mind maps (ADR-020): operations `ADD_TOPIC`, `UPDATE_TOPIC`, `MOVE_TOPIC`, `DELETE_TOPIC` (soft, whole subtree),
`RESTORE_TOPIC`, `UPDATE_MAP`; operations on existing topics carry `expectedVersion`. `UPDATE_TOPIC.changes` holds any
non-empty subset of `title` (≤ 2 000), `note` (Markdown, ≤ 20 000), `markers` (ids of the marker catalogue in
`@board/contracts`, at most one per group: priority, task, flag, star, person, arrow, symbol), `labels` (≤ 10, each
trimmed, 1–50 characters, unique ignoring case), `hyperlink` (absolute `http(s)` URL ≤ 2 048, or `null`), `image`
(`{ assetId, width }` with width 16–800 px, or `null`) and `style` (`fill` / `borderColor` / `textColor` `#rrggbb` or
`null` = theme, `shape` `RECT` / `ROUNDED` / `ELLIPSE` / `UNDERLINE` / `NONE` / `DIAMOND` / `HEXAGON` / `CAPSULE` / `PARALLELOGRAM` /
`CLOUD`, `fontSize` 10–48, `bold`, `italic`,
`borderWidth`, `borderStyle`, `textAlign`, `underline`, `strikethrough`, `lineColor`, `lineWidth` (see contracts); the
object replaces the whole style). `UPDATE_MAP.changes` holds `layout` (`MAP` / `LOGIC_RIGHT` / `LOGIC_LEFT` /
`ORG_DOWN` / `TREE`), `theme` (`default` / `dark` / `minimal` / `colourful` / `business` / `pastel` / `midnight` / `graphite` / `forest` /
`ocean` / `sunset` / `contrast`), `branchColoring` (`NONE` / `RAINBOW` / `MONO` / `LEVEL` / `RAINBOW_FILL`), `lineStyle`
(`CURVED` / `STRAIGHT` / `ELBOW`), `spacing` (`COMPACT` / `NORMAL` / `SPACIOUS`), `lineWidth` (`THIN` / `NORMAL` /
`THICK`), `taperedBranches` (boolean), `fontFamily` (`SANS` / `SERIF` / `MONO` / `HANDWRITTEN`) and `backgroundPattern`
(`NONE` / `DOTS` / `GRID`). Changes equal to the stored values bump no version.
Topics in snapshots, results and changes always carry these fields (defaults: empty note, no markers or labels, `null`
link and image, `{}` style; settings default to `default` / `NONE` / `CURVED` / `NORMAL` / `NORMAL` / `false` / `SANS` / `NONE`). A topic image must be an asset of the
same board with status `READY`, or an asset a live topic of the same map already shows (copies inside a duplicated map,
ADR-020 ruling P9); it is checked only when the asset id changes, otherwise the batch is rejected with `422
RULE_VIOLATION`, reason `ASSET_NOT_USABLE`. Adding or moving children does not bump the parent's version. An add or move whose parent was
deleted meanwhile is re-attached to the nearest surviving ancestor and a move that would create a cycle is skipped —
both are reported in `resolutions` (`REATTACHED` / `MOVE_REJECTED`) while the rest of the batch commits. Reasons:
`TOPIC_VERSION_CONFLICT`, `MIND_MAP_VERSION_CONFLICT` (409 `VERSION_CONFLICT`, nothing applied), `TOPIC_EXISTS`,
`OPERATION_ID_REUSED`, `WRONG_BOARD_KIND` (409), `TOPIC_NOT_FOUND` (404), `ROOT_TOPIC_IMMUTABLE`,
`TOPIC_LIMIT_EXCEEDED` (10 000 live topics), `TOPIC_NOT_DELETED`, `TOPIC_PARENT_REQUIRED`, `BOARD_MISMATCH` (422),
`BOARD_PERMISSION_DENIED` (403). The commit response does not include others' changes: when the committed revision
skips ahead, the client pulls `changes?afterRevision=`.
Structure (MM3): `ADD/UPDATE/DELETE/RESTORE_RELATIONSHIP`, `_BOUNDARY` and `_SUMMARY`; snapshots, results and changes
carry `relationships`, `boundaries` and `summaries` (empty for older entries) and topics carry `summaryId` and
`floatingPosition` (`null` by default). `MOVE_TOPIC` with `parentId: null` and a `floatingPosition` detaches a topic
(floating); a parent attaches it again. `ADD_SUMMARY` also creates the summary topic (`summaryId` set, a child of the
summary's parent but not an ordinary child); `DELETE_SUMMARY` deletes its subtree, `RESTORE_SUMMARY` restores the
summary topic only. A range (`memberIds`) is normalised to the longest contiguous run of live ordinary children in
sibling order — on add/update, and at the end of every batch after any add, move, delete or restore of a child of its
parent (`RANGE_NORMALISED` resolution); at the end of a batch, a topic that became a child of the parent in that batch
(added, moved in, restored) and sits strictly between two members joins the range first; a range left empty is deleted (with its summary topic subtree) and comes back
deleted in the result's `boundaries` / `summaries` (and its topics in `topics`), with no resolution. Deleting topics
deletes the relationships touching them and the summary of a deleted summary topic; `RESTORE_TOPIC` of a summary topic
also restores its summary, unless the summary's parent is deleted: then both stay deleted and the restore is reported
as `RANGE_NORMALISED` for the summary while the batch commits. Adding or restoring a
relationship whose endpoint is deleted is skipped (`RELATIONSHIP_DROPPED`) while the batch commits. Reasons:
`RELATIONSHIP_VERSION_CONFLICT`, `RANGE_VERSION_CONFLICT` (409 `VERSION_CONFLICT`, `conflicts[].target`
`RELATIONSHIP` / `BOUNDARY` / `SUMMARY`), `RELATIONSHIP_EXISTS`, `RANGE_EXISTS` (409), `RANGE_INVALID`,
`SUMMARY_TOPIC_FIXED`, `RELATIONSHIP_LIMIT_EXCEEDED` (1 000 live relationships), `RELATIONSHIP_NOT_DELETED`,
`RANGE_NOT_DELETED` (422).
`GET /boards/:id/elements[/:elementId]` from spec 20 is not implemented yet (the snapshot covers the editor's needs).

Notifications (spec 17, Phase 8.2): types `WORKSPACE_INVITATION`, `BOARD_INVITATION` and `BOARD_PERMISSION_CHANGED` are created
from outbox events (idempotent per source event and recipient); `USER_MENTION` and `COMMENT_REPLY` are in the contract and
are created by Phase 8.3. A notification carries `id`, `type`, `read`, `createdAt`, `actor { id, displayName } | null` and a
type-specific `data` (workspace/board id and name, `invitationId`, role; for permission changes the new explicit role,
`null` = removed). Only direct permission changes made by someone else notify; invitation notifications are marked read
when the invitation is accepted (token or by-id route), and a re-invite marks the earlier unread invitation notifications
for the same workspace or board as read. Live delivery: [`WEBSOCKET_PROTOCOL.md`](WEBSOCKET_PROTOCOL.md).

Real-time editing uses Socket.IO on `/socket.io` with the same commands and error contract — see
[`WEBSOCKET_PROTOCOL.md`](WEBSOCKET_PROTOCOL.md).

Remaining endpoints from spec section 20 (comments, history, templates, password reset) are
added as their phases are implemented.
