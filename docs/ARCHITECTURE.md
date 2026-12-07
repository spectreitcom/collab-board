# Architecture

> Living document. Status: **Phase 2** — foundation plus the Identity and Access module (accounts, sessions, auth guards). Decisions are recorded in [`adr/`](adr/).

## System overview

```
Browser ──HTTPS/WSS──▶ Nginx ─┬─ /            ▶ web   (TanStack Start SSR, :3000)
                              ├─ /api/        ▶ api   (NestJS modular monolith, :4000)
                              ├─ /socket.io/  ▶ api   (Socket.IO — Phase 6)
                              └─ /storage/    ▶ minio (S3-compatible storage, :9000)

web (SSR) ──HTTP (Docker network)──▶ api ──▶ PostgreSQL 18 (Prisma 7)
                                          ├─▶ Redis 8 (cache, presence, rate limits)
                                          └─▶ MinIO (assets — Phase 9)
```

- **One deployable backend** (modular monolith, ADR-002). No microservices or message brokers; modules can be extracted later
  because they communicate only through explicit interfaces.
- **Server-authoritative collaboration** (spec section 11, ADR-007 — Phase 6): PostgreSQL holds the current state; clients apply
  optimistic updates and reconcile with committed operations.

## Repository

| Path                                  | Responsibility                                                                 |
| ------------------------------------- | ------------------------------------------------------------------------------ |
| `apps/api`                            | NestJS 12 backend: REST, WebSocket (later), CQRS, Prisma, Pino                 |
| `apps/web`                            | TanStack Start frontend: SSR, routing, server state, UI                        |
| `packages/contracts`                  | Transport contracts shared by API and web (Zod schemas, enums, error contract) |
| `packages/api-client`                 | Typed HTTP client with error normalization                                     |
| `packages/canvas-engine`              | Framework-independent canvas math (viewport, geometry, hit tests, ordering)    |
| `packages/ui`                         | Shared React components and design tokens (shadcn/ui, Tailwind 4)              |
| `packages/utils`                      | Small helpers                                                                  |
| `packages/{eslint,typescript}-config` | Shared tooling configuration                                                   |
| `infrastructure/`                     | Nginx configuration and scripts                                                |

Build orchestration: pnpm workspaces + Turborepo (ADR-001). Shared libraries compile to ESM; the API is CommonJS.

## Backend (`apps/api`)

```
src/
├── main.ts                     bootstrap (Pino logger, configureApp, listen on ::)
├── app.module.ts               composition root — registers modules
├── config/                     Zod-validated environment, typed AppConfig
├── shared/
│   ├── domain/                 shared kernel: AggregateRoot, DomainEvent, DomainException (framework-free)
│   ├── application/            shared ports: TransactionManager, Clock
│   ├── infrastructure/         PrismaService, RedisService, logging
│   └── presentation/http/      configureApp (prefix, versioning, validation, CORS, Swagger), GlobalExceptionFilter
├── generated/prisma/           generated Prisma client (git-ignored)
└── modules/
    ├── health/                 liveness/readiness (supporting module, no domain layer)
    ├── identity/               accounts, sessions, tokens (DDD layers; see DOMAIN_MODEL.md)
    ├── workspaces/, boards/    workspaces, members, invitations; boards, favorites, BoardAccessPolicy
    ├── assets/                 uploads to S3-compatible storage, link previews (ADR-013)
    ├── canvas/                 canvas elements, board revisions, operation journal (ADR-009, ADR-010)
    ├── collaboration/          Socket.IO gateway, board rooms, presence (ADR-007, ADR-008, ADR-012)
    ├── comments/               comment threads on whiteboards, mentions; realtime via `comment:*` events (spec 13)
    └── notifications/          in-app notifications from outbox events, `/notifications` Socket.IO namespace (spec 17)
```

Each business module follows the layering from spec section 5.2:

```
modules/<context>/
├── domain/          aggregates, entities, value objects, events, repository interfaces, policies, exceptions
├── application/     commands, queries, handlers, event handlers, ports, DTOs
├── infrastructure/  Prisma repositories + mappers, adapters
└── presentation/    HTTP controllers + DTOs, WebSocket gateways
```

Dependency direction: `presentation → application → domain`, `infrastructure → application/domain`.
The domain layer imports nothing from NestJS, Prisma, Redis or transports (ADR-003). Writes are commands, reads are
queries (`@nestjs/cqrs`, ADR-004). Reliable cross-module events use a transactional outbox (Phase 3, ADR-015).

### HTTP pipeline

- Routes: `/api/v1/...` (URI versioning), `/api/health/{live,ready}` (version-neutral), `/api/docs` (Swagger, non-production).
- Global guards in order: rate limit (Redis) → CSRF → access token (secure by default, `@Public()` opt-out).
- Global `ValidationPipe` (whitelist, forbid unknown properties, transform); Helmet; cookie parsing; `trust proxy` = 1 hop.
- `GlobalExceptionFilter` maps every error to `ErrorResponse { code, reason?, message, details?, correlationId }`;
  domain categories map to HTTP status codes (`VERSION_CONFLICT` → 409). Unexpected errors never leak details.
- Logging: Pino JSON, `x-request-id` reused from Nginx or generated, sensitive headers/fields redacted, no request bodies.

## Frontend (`apps/web`)

- TanStack Start (SSR, served by `srvx` in production), TanStack Router (file routes in `src/routes`),
  TanStack Query (a new `QueryClient` per SSR request via `getRouter()`), Tailwind 4 with `@board/ui` tokens.
- API access: browser → same-origin `/api/` via `@board/api-client` (CSRF header, transparent refresh); SSR → `API_INTERNAL_URL`.
- Session: the root route loads the user through the `fetchSession` server function (forwards cookies, refreshes expired
  access tokens and forwards rotated cookies). `_authenticated` routes redirect anonymous users to `/login?redirect=…`.
- Feature structure (spec section 21): `features/<feature>/` for auth, workspaces, boards and canvas (collaboration,
  comments, … follow in later phases); routes stay thin.
- Board editor (`features/canvas`, ADR-006, ADR-011): `/boards/$boardId` renders full-screen and loads the editor
  lazily inside `ClientOnly` (Konva never runs during SSR); `/boards/$boardId/settings` holds board metadata. Zustand
  stores per concern, tools with an interaction state machine, editor commands as the single write path.
- Canvas persistence (Phase 5, ADR-009/010): the editor starts from `GET /boards/:id/canvas` (snapshot, never refetched in
  the background); the canvas store reports locally changed element ids to `CanvasSync` (`features/canvas/sync`), which
  diffs the server-confirmed state against the editor model, sends operation batches (autosave after 500 ms of quiet,
  at least every 2 s), retries with the same operation id, and reconciles version conflicts with the authoritative
  state. The header shows the save state.
- Real-time collaboration (Phase 6, `features/collaboration`, `docs/WEBSOCKET_PROTOCOL.md`): `connectBoardSession`
  joins the board room over Socket.IO, submits batches over the socket (REST while disconnected), applies other users'
  committed batches in revision order (`RevisionStream`, journal replay, snapshot fallback), and shows presence (avatars,
  connection state), remote cursors and selections (Konva collaboration layer).
- Undo/redo (Phase 6b, `features/canvas/history`): per-editor stack of element states before/after each local change;
  undo/redo apply them as a new local change (synced as ordinary operations, deletions undone with `RESTORE_ELEMENT`)
  and are refused when another user changed the elements since. PNG export (`features/canvas/export`) renders the
  board or the selection off screen (every element, not only the visible ones) with Konva.
- Media on the canvas (Phase 4b): images are uploaded with presigned POSTs to MinIO and served through `/storage/`
  presigned URLs on the same origin (ADR-013); link cards get server-side previews; supported videos (YouTube, Vimeo,
  Loom) play in a sandboxed iframe overlay; pen, highlighter, eraser and connectors are canvas elements.

## Infrastructure

- `docker-compose.yml` — production-like base stack; `docker-compose.dev.yml` — hot reload; `docker-compose.prod.yml` — HTTPS,
  required secrets, restart policies. See [README](../README.md).
- Images: multi-stage Dockerfiles in `apps/api` and `apps/web`, non-root runtime, health checks.
- CI: `.github/workflows/ci.yml` — format, lint, typecheck, unit, integration, build, E2E, Docker images, Compose smoke test.

## Cross-cutting concerns

| Concern           | Approach                                                            | Status    |
| ----------------- | ------------------------------------------------------------------- | --------- |
| Configuration     | Zod-validated env at startup (`apps/api/src/config/env.ts`)         | Done      |
| Errors            | Shared `ErrorResponse` contract, domain exception categories        | Done      |
| Logging           | Pino, request ids, redaction                                        | Done      |
| Health            | `/api/health/live`, `/api/health/ready` (PostgreSQL + Redis)        | Done      |
| AuthN/AuthZ       | JWT access + rotating refresh tokens, policies per module (ADR-014) | Phase 2–3 |
| Real-time         | Socket.IO, board rooms, revisions, idempotent operations            | Phase 6   |
| Metrics / tracing | Prometheus / OpenTelemetry                                          | Phase 11  |
