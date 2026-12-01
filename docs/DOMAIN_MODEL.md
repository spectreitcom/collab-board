# Domain model

> Living document — each phase documents the aggregates, value objects, invariants and events it implements.
> Source of truth for requirements: [`app-description.md`](app-description.md) sections 6–18.

## Bounded contexts

| Context             | Classification | Responsibility                              | Module                  | Phase | Status  |
| ------------------- | -------------- | ------------------------------------------- | ----------------------- | ----- | ------- |
| Identity and Access | Generic        | Authentication, sessions, users             | `modules/identity`      | 2     | Planned |
| Workspaces          | Supporting     | Teams, membership, roles                    | `modules/workspaces`    | 3     | Planned |
| Boards              | Core           | Board lifecycle and metadata                | `modules/boards`        | 3     | Planned |
| Canvas              | Core           | Elements, geometry, board content           | `modules/canvas`        | 5     | Planned |
| Collaboration       | Core           | Real-time synchronization, presence         | `modules/collaboration` | 6     | Planned |
| Sharing             | Supporting     | Board permissions, invitations, share links | `modules/sharing`       | 8     | Planned |
| Comments            | Supporting     | Threads, replies, mentions                  | `modules/comments`      | 8     | Planned |
| Notifications       | Supporting     | User notifications                          | `modules/notifications` | 8     | Planned |
| Assets              | Supporting     | Uploaded files (S3)                         | `modules/assets`        | 9     | Planned |
| Templates           | Supporting     | Reusable board templates                    | `modules/templates`     | 9     | Planned |
| History             | Supporting     | Operation history, snapshots                | `modules/history`       | 10    | Planned |
| Export              | Supporting     | PNG / JSON export                           | `modules/export`        | 10    | Planned |

## Shared kernel (`apps/api/src/shared/domain`)

| Building block       | Purpose                                                                                                                                            |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AggregateRoot<TId>` | Base for aggregate roots; collects domain events (`raise`), released once via `pullDomainEvents()` after commit                                    |
| `DomainEvent`        | `eventName` + `occurredAt`; concrete events are immutable classes per context                                                                      |
| `DomainException`    | Business-rule failure with `category` (`NOT_FOUND`, `FORBIDDEN`, `CONFLICT`, `VERSION_CONFLICT`, `RULE_VIOLATION`) and a machine-readable `reason` |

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
