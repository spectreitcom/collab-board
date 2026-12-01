# ADR-002 – Modular Monolith Architecture

- **Status:** Accepted
- **Date:** 2026-12-01

## Context

The product has twelve bounded contexts (spec section 6) but a small team, one database and strong consistency needs around
board revisions. The specification requires one deployable backend and forbids microservices, RabbitMQ and Kafka initially,
while keeping future extraction of modules possible.

## Decision

- All business modules run inside **one NestJS application** (`apps/api`) and one deployable unit.
- Each bounded context is a NestJS module under `src/modules/<context>/` owning its domain model, use cases and persistence.
- Modules communicate only through explicit public application interfaces: commands, queries, domain/integration events and
  application ports. A module never accesses another module's repositories or tables directly.
- One PostgreSQL database with logical table ownership per context (one Prisma schema file per context).
- Reliable cross-module business events use a transactional outbox (ADR-015); transient notifications use in-process events.

## Implementation notes (Phase 3)

- Published cross-module ports live in `src/shared/application/module-ports.ts`: `UserDirectory` (implemented by Identity),
  `WorkspaceDirectory` (implemented by Workspaces, used by Boards for membership checks) and `SecureTokens`. Each port is
  provided by the owning module; consumers depend only on the interface token.
- Cross-context references are plain ids without foreign keys (`workspace_members.user_id`, `boards.workspace_id`); effects
  such as "workspace deleted → its boards deleted" travel through the outbox (ADR-015).
- Value objects needed by several contexts (`UserId`, `Email`) moved from Identity to the shared kernel
  (`src/shared/domain`).

## Alternatives

- **Microservices** — independent scaling and deployment, but distributed transactions, network failure modes and operational
  cost are not justified now; explicitly excluded by the specification.
- **Layered monolith without module boundaries** — faster initially, but boundaries erode and extraction becomes impractical.

## Consequences

- Simple deployment, local transactions and straightforward debugging.
- Boundary discipline relies on conventions and review (no physical isolation); circular module dependencies must be avoided.
- Horizontal backend scaling is out of the MVP (spec section 36); Socket.IO scaling will need a Redis adapter later.
