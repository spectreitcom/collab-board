# Architecture Decision Records

Format: Title, Status, Context, Decision, Alternatives, Consequences (spec section 38).
Deviations from the specification are always recorded here.

| ADR                                            | Title                                       | Status                                                                    |
| ---------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------- |
| [001](ADR-001-monorepo-turborepo-pnpm.md)      | Monorepo with Turborepo and pnpm            | Accepted                                                                  |
| [002](ADR-002-modular-monolith.md)             | Modular Monolith Architecture               | Accepted                                                                  |
| [003](ADR-003-ddd-clean-architecture.md)       | Domain-Driven Design and Clean Architecture | Accepted                                                                  |
| [004](ADR-004-cqrs-nestjs.md)                  | CQRS with NestJS                            | Accepted                                                                  |
| [005](ADR-005-postgresql-prisma.md)            | PostgreSQL and Prisma                       | Accepted                                                                  |
| [006](ADR-006-konva-canvas-engine.md)          | Konva.js as Canvas Rendering Engine         | Accepted — implemented in Phase 4                                         |
| 007                                            | Server-Authoritative Collaboration          | Planned (Phase 6)                                                         |
| 008                                            | WebSocket Communication with Socket.IO      | Planned (Phase 6)                                                         |
| 009                                            | Optimistic Concurrency Control              | Planned (Phase 5)                                                         |
| 010                                            | Canvas Operations and Revision Tracking     | Planned (Phase 5)                                                         |
| [011](ADR-011-frontend-state-management.md)    | Frontend State Management                   | Accepted (Phase 4)                                                        |
| 012                                            | Redis Cache and Presence                    | Planned (Phase 6)                                                         |
| 013                                            | S3-Compatible Asset Storage                 | Planned (Phase 9) — includes MinIO image source and presigned URL routing |
| [014](ADR-014-authentication-authorization.md) | Authentication and Authorization            | Accepted (Phase 2–3)                                                      |
| [015](ADR-015-transactional-outbox.md)         | Transactional Outbox                        | Accepted (Phase 3)                                                        |
| 016                                            | Deferred CRDT and Offline-First Support     | Planned (Phase 6)                                                         |
