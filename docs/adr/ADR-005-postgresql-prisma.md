# ADR-005 – PostgreSQL and Prisma

- **Status:** Accepted
- **Date:** 2026-12-01

## Context

The modular monolith needs one transactional store for the current application state, with row-level locking for
board revision serialization, unique constraints for operation idempotency and JSONB for element-specific properties
(spec sections 11 and 19). The specification mandates PostgreSQL and Prisma ORM.

## Decision

- **PostgreSQL 18** as the single database; table ownership is separated logically per bounded context.
- **Prisma 7.10.1** (latest stable). The npm `latest` tag pointed to `8.0.0-rc.36` at the time of the decision,
  so the release candidate was not used.
- Prisma 7 setup:
  - `prisma.config.ts` holds the schema path, migrations path, seed command and datasource URL
    (optional, so `prisma generate` works without a database).
  - Multi-file schema in `prisma/schema/` — `schema.prisma` holds the generator and datasource; each bounded context
    adds its own `<context>.prisma` file.
  - Generator `prisma-client` with `moduleFormat = "cjs"` and `importFileExtension = "js"`, output to
    `src/generated/prisma` (git-ignored, generated on `postinstall` and before every build).
  - Driver adapter `@prisma/adapter-pg` (`pg`) — required by Prisma 7.
- `PrismaService` is a single global provider. Only infrastructure adapters (repositories, read-model queries) use it;
  Prisma models are mapped to domain objects and never exposed outside the infrastructure layer.
- Integration tests use real PostgreSQL via Testcontainers.

## Alternatives

- **Prisma 8 RC** — not production-ready.
- **TypeORM / MikroORM / Drizzle** — would replace a technology required by the specification.
- **One Prisma schema file** — harder to keep bounded-context ownership visible.

## Consequences

- Generated client must be regenerated after schema changes (`pnpm db:generate`; also runs on `postinstall` and `build`).
- Jest maps `.js` specifiers back to `.ts` sources (`moduleNameMapper`) so tests can load the generated client.
- Row locks (`SELECT … FOR UPDATE`) for revision serialization will use `$queryRaw` / interactive transactions.
