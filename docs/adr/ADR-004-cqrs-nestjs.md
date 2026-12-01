# ADR-004 – CQRS with NestJS

- **Status:** Accepted
- **Date:** 2026-12-01

## Context

Reads (board lists, canvas snapshots, operation replay) and writes (operation commits with locking and idempotency) have very
different shapes and performance needs. The specification requires `@nestjs/cqrs`, without separate databases or event sourcing.

## Decision

- `@nestjs/cqrs` 12 (`CqrsModule.forRoot()` in the composition root).
- **Commands** represent user intentions, run business logic, validate invariants, persist changes and raise domain events.
- **Queries** return read models optimized for the caller; they may use Prisma directly through application read ports and
  infrastructure adapters, and never modify state.
- Controllers and WebSocket gateways only translate transport input into commands/queries.
- Handlers are plain classes with injected ports, testable without the Nest container.
- PostgreSQL stores current state; there is no event sourcing (ADR-010 covers the operation journal used for sync).

## Implementation notes (Phase 3)

- Read models are application ports (`WorkspaceReadModel`, `BoardReadModel`) implemented with Prisma in infrastructure;
  query handlers join them with data from other modules through published ports (e.g. member display names via
  `UserDirectory`), never through foreign repositories.
- Related use cases share one command where the spec lists several: `UpdateBoard` covers rename, description and
  visibility (one PATCH with `expectedVersion`), `ChangeBoardLifecycle` covers archive/restore/delete, `SetBoardFavorite`
  covers add/remove, `ListBoards` covers workspace boards, search, favorites and recent. `LeaveWorkspace` is
  `RemoveWorkspaceMember` with the actor as target. Each variant raises the event named in the spec.
- Domain events go to the transactional outbox (ADR-015) rather than the in-process `EventBus`.

## Alternatives

- **Service classes with mixed read/write methods** — simpler, but read optimizations leak into write models.
- **Separate read database / event sourcing** — unnecessary complexity for the MVP; explicitly excluded.

## Consequences

- Clear entry points per use case; easy to add cross-cutting behaviour (logging, metrics) around buses.
- More files per feature (command, handler, DTO, test).
- Domain events raised by aggregates are published after the transaction commits; reliable ones go through the outbox (ADR-015).
