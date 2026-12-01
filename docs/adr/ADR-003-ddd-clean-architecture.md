# ADR-003 – Domain-Driven Design and Clean Architecture

- **Status:** Accepted
- **Date:** 2026-12-01

## Context

The core domains (Boards, Canvas, Collaboration) carry non-trivial invariants: element versioning, ordering, permissions and
conflict detection. The specification requires DDD, Clean Architecture, repository pattern and domain events, with business
logic kept out of controllers, gateways and repositories.

## Decision

- Each business module has four layers: `domain/`, `application/`, `infrastructure/`, `presentation/` (spec section 5.2).
- Dependency direction: presentation → application → domain; infrastructure → application/domain.
- The **domain layer is framework-free**: no NestJS, Prisma, Redis, Socket.IO or HTTP imports. A shared kernel in
  `src/shared/domain` provides `AggregateRoot` (collects events), `DomainEvent` and `DomainException`
  (`category` + `reason`). It is intentionally not based on `@nestjs/cqrs`'s `AggregateRoot`.
- Repository interfaces live in the domain layer; Prisma implementations and mappers in infrastructure. Prisma models and
  domain entities are never exposed through APIs.
- Domain exceptions are mapped to transport errors by presentation-layer filters (`GlobalExceptionFilter` for HTTP).
- Simple supporting modules (e.g. `health`) may use a flat structure — unnecessary abstractions are avoided.

## Alternatives

- **Transaction scripts in services** — less code, but invariants scatter across services and controllers.
- **Using Prisma models as domain entities** — couples the domain to the ORM and the database shape.

## Consequences

- Domain and application logic is unit-testable without a database or Nest application.
- Mapping code (Prisma ↔ domain ↔ DTO) is required per aggregate.
- Reviewers must enforce the import rules; a lint rule for layer boundaries can be added if violations appear.
