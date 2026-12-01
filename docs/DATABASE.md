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

| Model                                           | Context       | Phase | Status  |
| ----------------------------------------------- | ------------- | ----- | ------- |
| User, Session, PasswordResetToken               | Identity      | 2     | Planned |
| Workspace, WorkspaceMember, WorkspaceInvitation | Workspaces    | 3     | Planned |
| Board, BoardCanvasState, BoardFavorite          | Boards        | 3     | Planned |
| OutboxEvent                                     | Shared        | 3     | Planned |
| CanvasElement, BoardOperation                   | Canvas        | 5     | Planned |
| BoardPermission, BoardInvitation, ShareLink     | Sharing       | 8     | Planned |
| CommentThread, Comment                          | Comments      | 8     | Planned |
| Notification                                    | Notifications | 8     | Planned |
| Asset                                           | Assets        | 9     | Planned |
| Template, TemplateCategory                      | Templates     | 9     | Planned |
| BoardSnapshot                                   | History       | 10    | Planned |

## Identity (`prisma/schema/identity.prisma`)

| Table      | Key columns                                                                                                                                                                                                     | Constraints / indexes                                                                                         |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `users`    | `id uuid`, `email varchar(254)` (normalized lower-case), `display_name varchar(64)`, `password_hash` (Argon2id), `created_at`, `updated_at`                                                                     | PK `id`, unique `email`                                                                                       |
| `sessions` | `id uuid`, `user_id`, `refresh_token_hash char(64)`, `previous_refresh_token_hash`, `rotated_at`, `user_agent`, `ip_address`, `created_at`, `last_used_at`, `expires_at`, `revoked_at`, `revoked_reason` (enum) | PK `id`, FK `user_id → users` (cascade), index `(user_id, revoked_at, expires_at)` for active-session lookups |

Refresh tokens are never stored — only SHA-256 hashes of their secrets. Concurrent registrations with the same email are
resolved by the unique index (`P2002` → `409 EMAIL_ALREADY_TAKEN`).
