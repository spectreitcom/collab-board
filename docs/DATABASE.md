# Database

> Living document. Status: **Identity tables** (`users`, `sessions`) since Phase 2. Models are added per bounded context.
> Decisions: [ADR-005](adr/ADR-005-postgresql-prisma.md).

## Setup

- PostgreSQL 18, one database for the modular monolith; table ownership is separated logically per bounded context.
- Prisma 7.10 with the `@prisma/adapter-pg` driver adapter; configuration in `apps/api/prisma.config.ts`.
- Multi-file schema: `apps/api/prisma/schema/schema.prisma` (generator + datasource) plus one `<context>.prisma` file per context.
- Migrations: `apps/api/prisma/migrations`, applied by the `migrate` service (`prisma migrate deploy`) before the API starts.

## Commands

```bash
pnpm --filter @board/api db:generate         # regenerate the client after schema changes
pnpm --filter @board/api db:migrate          # create + apply a migration in development (needs DATABASE_URL)
docker compose run --rm migrate              # apply migrations in Docker
docker compose exec api pnpm db:seed         # seed
```

## Conventions (spec section 19)

- UUID primary keys for business identifiers; foreign keys and database constraints for critical invariants.
- Element-specific properties in `JSONB`; frequently queried properties in dedicated columns.
- Optimistic concurrency via `version` columns; board revisions as `BIGINT`, serialized as decimal strings in contracts.
- Soft deletion (`deletedAt`) where restoration is required; cursor-based pagination for large collections.
- Prisma models are never exposed outside the infrastructure layer — repositories map them to domain objects.
- Indexes follow actual query patterns and are documented next to the model.
- Naming: models in PascalCase in Prisma, tables and columns in `snake_case` (`@@map` / `@map`), timestamps `timestamptz(3)`.

## Models

| Model                                                     | Context       | Phase         | Status  |
| --------------------------------------------------------- | ------------- | ------------- | ------- |
| User, Session                                             | Identity      | 2             | Done    |
| PasswordResetToken                                        | Identity      | 8             | Planned |
| Workspace, WorkspaceMember, WorkspaceInvitation           | Workspaces    | 3             | Done    |
| Board, BoardFavorite, BoardPermission                     | Boards        | 3, 8          | Done    |
| OutboxEvent                                               | Shared        | 3             | Done    |
| BoardCanvasState, CanvasElement, BoardOperation           | Canvas        | 5             | Done    |
| MindMap, MindMapTopic, MindMapOperation, MindMapViewState | Mindmaps      | 8c (MM1, MM2) | Done    |
| BoardInvitation, ShareLink                                | Sharing       | 8             | Planned |
| CommentThread, Comment                                    | Comments      | 8             | Planned |
| Notification                                              | Notifications | 8             | Planned |
| Asset                                                     | Assets        | 4b            | Done    |
| Template, TemplateCategory                                | Templates     | 9             | Planned |
| BoardSnapshot                                             | History       | 10            | Planned |

## Identity (`prisma/schema/identity.prisma`)

| Table      | Key columns                                                                                                                                                                                                     | Constraints / indexes                                                                                         |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `users`    | `id uuid`, `email varchar(254)` (normalized lower-case), `display_name varchar(64)`, `password_hash` (Argon2id), `created_at`, `updated_at`                                                                     | PK `id`, unique `email`                                                                                       |
| `sessions` | `id uuid`, `user_id`, `refresh_token_hash char(64)`, `previous_refresh_token_hash`, `rotated_at`, `user_agent`, `ip_address`, `created_at`, `last_used_at`, `expires_at`, `revoked_at`, `revoked_reason` (enum) | PK `id`, FK `user_id → users` (cascade), index `(user_id, revoked_at, expires_at)` for active-session lookups |

Refresh tokens are never stored — only SHA-256 hashes of their secrets. Concurrent registrations with the same email are
resolved by the unique index (`P2002` → `409 EMAIL_ALREADY_TAKEN`).

## Workspaces (`prisma/schema/workspaces.prisma`)

| Table                   | Key columns                                                                                                                                                       | Constraints / indexes                                                                      |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `workspaces`            | `id uuid`, `name varchar(80)`, `version` (optimistic concurrency of the aggregate incl. members), `created_at`, `updated_at`, `deleted_at` (soft delete)          | PK `id`                                                                                    |
| `workspace_members`     | `workspace_id`, `user_id` (no FK to `users` — other context), `role` (enum `workspace_role`), `joined_at`                                                         | PK `(workspace_id, user_id)` (no duplicate memberships), index `user_id` ("my workspaces") |
| `workspace_invitations` | `id uuid`, `workspace_id`, `email`, `role`, `token_hash char(64)` (SHA-256), `invited_by`, `created_at`, `expires_at`, `accepted_at`, `accepted_by`, `revoked_at` | unique `token_hash`, index `(workspace_id, email)`, FK `workspace_id` (cascade)            |

## Boards (`prisma/schema/boards.prisma`)

| Table               | Key columns                                                                                                                                                                                                                                                                                                                                                                          | Constraints / indexes                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `boards`            | `id uuid`, `workspace_id` (no FK — deletion propagates through the outbox), `owner_id`, `name varchar(120)`, `description varchar(1000)`, `thumbnail_url`, `visibility`, `status`, `kind` (enum `board_kind`: `WHITEBOARD`/`MIND_MAP`, default `WHITEBOARD`, immutable — ADR-020), `version` (metadata, independent of the canvas revision), timestamps, `archived_at`, `deleted_at` | index `(workspace_id, status, updated_at)` (workspace lists), index `owner_id`            |
| `board_favorites`   | `user_id`, `board_id`, `created_at`                                                                                                                                                                                                                                                                                                                                                  | PK `(user_id, board_id)`, FK `board_id` (cascade)                                         |
| `board_permissions` | `board_id` (FK cascade), `user_id` (no FK — Identity context), `role` (enum `board_role`: EDITOR/COMMENTER/VIEWER), `granted_by`, `created_at`, `updated_at`                                                                                                                                                                                                                         | PK `(board_id, user_id)`, index `user_id` (boards shared with a user)                     |
| `board_invitations` | `id`, `board_id` (FK cascade), `email`, `role` (`board_role`), `token_hash` (SHA-256), `invited_by`, `created_at`, `expires_at`, `accepted_at`, `accepted_by`, `revoked_at`                                                                                                                                                                                                          | unique `token_hash`, index `(board_id, email)` (pending per board/address), index `email` |
| `share_links`       | `id`, `board_id` (FK cascade), `role` (`board_role`), `token_hash` (SHA-256), `created_by`, `created_at`, `expires_at` (null: never), `revoked_at`                                                                                                                                                                                                                                   | unique `token_hash`, index `board_id`                                                     |

## Outbox (`prisma/schema/outbox.prisma`, ADR-015)

| Table           | Key columns                                                                                                                                                                                                                                                     | Constraints / indexes                                                                                        |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `outbox_events` | `id uuid`, `event_type`, `aggregate_type`, `aggregate_id`, `payload jsonb`, `metadata jsonb` (`correlationId`, `causationId`, `occurredAt`), `status` (`PENDING`/`PROCESSED`/`FAILED`), `attempts`, `next_retry_at`, `created_at`, `processed_at`, `last_error` | index `(status, next_retry_at)` (processor, failed event inspection), index `(aggregate_type, aggregate_id)` |

Inspect failed events: `SELECT id, event_type, attempts, last_error FROM outbox_events WHERE status = 'FAILED';`
Re-queue one: `UPDATE outbox_events SET status = 'PENDING', next_retry_at = now() WHERE id = '…';`

## Assets (`prisma/schema/assets.prisma`, ADR-013)

| Table    | Key columns                                                                                                                                                                                                                                                                                                              | Constraints / indexes                                                                                                            |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `assets` | `id uuid`, `workspace_id`, `board_id`, `uploaded_by` (no cross-context FKs), `storage_key` (derived from ids), `original_file_name`, `mime_type`, `size` (declared while `PENDING`, verified when `READY`), `width`, `height`, `checksum char(64)` (SHA-256), `status` (`PENDING`/`READY`), `created_at`, `completed_at` | unique `storage_key`, index `(workspace_id, status)` (quota), index `(status, created_at)` (abandoned uploads), index `board_id` |

File contents live in MinIO (bucket `S3_BUCKET`, private); PostgreSQL holds metadata only.

## Canvas (`prisma/schema/canvas.prisma`, ADR-009, ADR-010)

| Table                 | Key columns                                                                                                                                                                                                                                                                                                                        | Constraints / indexes                                                                                                                                                                               |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `board_canvas_states` | `board_id` (PK, FK cascade), `revision bigint`, `updated_at` — created lazily by the first commit; locked with `SELECT … FOR UPDATE` per commit                                                                                                                                                                                    | check `revision >= 0`                                                                                                                                                                               |
| `canvas_elements`     | `id uuid`, `board_id` (FK cascade), `type`, `x`, `y`, `width`, `height`, `rotation`, `order_key varchar(128)` (fractional index), `opacity`, `locked`, `visible`, `parent_id` (Phase 7), `properties jsonb` (per type), `version int` (optimistic concurrency), `created_by`, `updated_by`, timestamps, `deleted_at` (soft delete) | indexes `(board_id, deleted_at)` (snapshot), `(board_id, order_key)`, `(board_id, parent_id)`; checks: opacity in [0, 1], positive size, rotation in [0, 360), version ≥ 1, properties is an object |
| `board_operations`    | `id uuid`, `operation_id` (client id), `board_id` (FK cascade), `revision bigint`, `base_revision`, `actor_id`, `client_id`, `type` (operation type or `BATCH`), `payload jsonb` (operations), `result jsonb` (element states after the batch), `created_at`                                                                       | unique `(board_id, operation_id)` (idempotency), unique `(board_id, revision)`, index `(board_id, created_at)`; check `revision >= 1`                                                               |

## Mindmaps (`prisma/schema/mindmaps.prisma`, ADR-020)

| Table                  | Key columns                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Constraints / indexes                                                                                          |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `mind_maps`            | `board_id` (PK, FK cascade), `revision bigint`, `layout varchar(16)` (`MAP`/`LOGIC_RIGHT`/`LOGIC_LEFT`/`ORG_DOWN`/`TREE`), `theme varchar(16)` (default `'default'`), `branch_coloring varchar(16)` (default `'NONE'`), `line_style varchar(16)` (default `'CURVED'`) — MM2, `spacing varchar(16)` (default `'NORMAL'`), `line_width varchar(16)` (default `'NORMAL'`), `tapered_branches boolean` (default `false`), `font_family varchar(16)` (default `'SANS'`), `background_pattern varchar(16)` (default `'NONE'`) — MM2b, `version int` (optimistic concurrency of the settings), `updated_at` — created lazily by the first commit together with the root topic; locked with `SELECT … FOR UPDATE` per commit                                                                                                                                                                                                                                     |                                                                                                                |
| `mind_map_topics`      | primary key `(board_id, id)`: client-generated topic ids are unique per board only; `id uuid` (the root topic's id = board id), `board_id` (FK cascade), `parent_id` (null for the root), `order_key varchar(128)` (fractional index among siblings, ties broken by id), `side varchar(8)` (`LEFT`/`RIGHT`, root children only), `title varchar(2000)`, MM2 content: `note text` (default `''`), `markers varchar(32)[]` and `labels varchar(50)[]` (default `{}`; the columns are nullable — a Prisma list-default quirk — but the API always writes arrays; the repository maps `NULL` to `[]`, the snapshot read model does not yet), `hyperlink varchar(2048)`, `image jsonb` (`{ assetId, width }`, no FK — an asset deleted later leaves a dangling reference the editor draws as a broken image), `style jsonb` (default `'{}'`), `version int`, `created_by`, `updated_by`, timestamps, `deleted_at` (soft delete of whole subtrees, restorable) | indexes `(board_id, deleted_at)` (snapshot, live count), `(board_id, parent_id)` (children, subtree walks)     |
| `mind_map_operations`  | `id uuid`, `operation_id` (client id), `board_id` (FK cascade), `revision bigint`, `base_revision`, `actor_id`, `client_id`, `type` (operation type or `BATCH`), `payload jsonb` (operations), `result jsonb` (topic states, settings and resolutions after the batch), `created_at`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | unique `(board_id, operation_id)` (idempotency), unique `(board_id, revision)`, index `(board_id, created_at)` |
| `mind_map_view_states` | `board_id` (FK cascade), `user_id` (no FK — Identity context), `collapsed uuid[]` (folded topics), `updated_at` — per-user, unversioned, outside the journal                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | PK `(board_id, user_id)`                                                                                       |

Before the first commit a map has no rows: the read model returns a virtual root topic "Central Topic" (id = board
id, order key `a0`, timestamps of the board).
