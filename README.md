# Board

Collaborative whiteboard — infinite canvas, real-time collaboration, workspaces and boards.
Modular-monolith NestJS backend, TanStack Start (SSR) frontend, PostgreSQL, Redis and S3-compatible storage (MinIO).

> **Status:** Phase 2 done (accounts, sign-in, sessions). See [`docs/IMPLEMENTATION_PLAN.md`](docs/IMPLEMENTATION_PLAN.md)
> and [`docs/PROGRESS.md`](docs/PROGRESS.md). The specification is [`docs/app-description.md`](docs/app-description.md).

## Quick start (Docker)

Requirements: Docker with Compose v2. Nothing else needs to be installed on the host.

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

Open <http://localhost>. A `.env` file is optional in development (safe defaults); see [`.env.example`](.env.example).

| URL                                 | What                                     |
| ----------------------------------- | ---------------------------------------- |
| <http://localhost>                  | Web app (SSR, Vite HMR)                  |
| <http://localhost/api/health/ready> | API readiness (PostgreSQL + Redis)       |
| <http://localhost/api/docs>         | Swagger UI (not available in production) |
| <http://localhost:9001>             | MinIO console (dev only)                 |

Ports bound to `127.0.0.1` in development: PostgreSQL `5432`, Redis `6379`, API `4000`, MinIO `9000`/`9001`
(override with the `*_HOST_PORT` variables).

### Common commands

```bash
docker compose run --rm migrate          # apply database migrations
docker compose exec api pnpm db:seed     # seed the database
docker compose exec api pnpm test        # backend unit tests
docker compose exec web pnpm test        # frontend unit tests
```

Source files are bind-mounted, so changes reload automatically. `node_modules`, build outputs and generated code live in
container volumes. After changing dependencies, rebuild and renew them:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build --renew-anon-volumes
```

### Production-like stack (HTTPS)

```bash
./infrastructure/scripts/generate-local-cert.sh   # self-signed certificate for local testing only
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

Production requires `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `WEB_URL` and
`JWT_ACCESS_SECRET` (≥ 32 characters)
(the stack refuses to start without them). Only Nginx publishes ports (80 → 443 redirect, 443).

## Local development without Docker

Requirements: Node.js ≥ 24.15 (`nvm use`), pnpm 10.22 (`corepack enable`), Docker (for PostgreSQL/Redis and integration tests).

```bash
pnpm install
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis
export DATABASE_URL=postgresql://board:board@localhost:5432/board REDIS_URL=redis://localhost:6379
export JWT_ACCESS_SECRET=local-development-secret-change-me-0123456789 COOKIE_SECURE=false
pnpm dev                                    # all apps in watch mode (web :3000, api :4000)
```

| Command                                     | Description                                                                               |
| ------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `pnpm build`                                | Build all packages and apps                                                               |
| `pnpm typecheck`                            | TypeScript checks                                                                         |
| `pnpm lint`                                 | ESLint                                                                                    |
| `pnpm test`                                 | Unit tests (Jest for the API, Vitest elsewhere)                                           |
| `pnpm --filter @board/api test:integration` | API integration tests (Testcontainers, needs Docker)                                      |
| `pnpm --filter @board/web test:e2e`         | Playwright smoke tests (`pnpm --filter @board/web exec playwright install chromium` once) |
| `pnpm format` / `pnpm format:check`         | Prettier                                                                                  |

## Repository layout

```
apps/
  api/                 NestJS 12 modular monolith (CQRS, Prisma 7, Pino)
  web/                 TanStack Start frontend (SSR, Router, Query, Tailwind 4)
packages/
  contracts/           Shared REST/WebSocket contracts and Zod schemas
  api-client/          Typed HTTP client
  canvas-engine/       Framework-independent canvas geometry
  ui/                  Shared React components (shadcn/ui)
  utils/               Small shared helpers
  eslint-config/       Shared ESLint flat config
  typescript-config/   Shared tsconfig presets
infrastructure/
  nginx/               Reverse proxy configuration (dev HTTP, prod HTTPS)
  scripts/             Helper scripts
docs/                  Specification, plan, progress, ADRs
```
