<div align="center">

# Board

**A collaborative whiteboard: an infinite canvas where a team sketches, plans and diagrams together in real time.**

NestJS · TanStack Start · React Konva · PostgreSQL · Redis · Socket.IO · MinIO · Docker

</div>

![Board editor with two collaborators: live cursors, a remote selection, presence avatars and the properties panel](docs/images/editor.png)

<p align="center"><sub>Alice edits the board while Bob (selecting the decision) and Carol (pointing at a note) work alongside her.</sub></p>

## Features

|                                   |                                                                                                                                                              |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 🧭 **Infinite canvas**            | Pan, zoom to the cursor, zoom to fit, minimap, grid with snapping and alignment guides; stays at 60 FPS with 500+ elements.                                  |
| 🗒️ **Rich elements**              | Sticky notes, text, rectangles, ellipses, diamonds, triangles, frames, groups, images, link and video cards, pen and highlighter strokes.                    |
| 🔗 **Connectors**                 | Straight, elbow and curved connectors that follow the elements they connect.                                                                                 |
| 👥 **Real-time collaboration**    | Live operations over Socket.IO, cursors, selections and presence; conflicts resolved by the server, reconnection with replay of missed changes.              |
| 💾 **Autosave you can trust**     | Every change is an idempotent operation with per-element versions; nothing is silently overwritten, and offline edits are sent when the connection returns.  |
| ↩️ **Undo and redo**              | Per-user history that never undoes someone else's work.                                                                                                      |
| 🔐 **Workspaces and permissions** | Workspaces with roles, invitations, private or shared boards, per-board Editor / Commenter / Viewer roles; access changes apply to open editors immediately. |
| 🖼️ **Export**                     | PNG export of the whole board, the selection or a frame, at 1–3× resolution, with an optional transparent background.                                        |

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/images/workspace.png" alt="Workspace page listing boards with favorites" /></td>
    <td width="50%"><img src="docs/images/sharing.png" alt="Board settings with the Sharing section: owner and a member with the Editor role" /></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Workspaces and boards</b> — search, favorites, archive</sub></td>
    <td align="center"><sub><b>Sharing</b> — give workspace members a role on one board</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/export.png" alt="Export as PNG dialog over the editor" /></td>
    <td width="50%"><img src="docs/images/board-export.png" alt="The exported PNG of the board" /></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Export dialog</b> — board, selection or frame</sub></td>
    <td align="center"><sub><b>The exported image</b> — rendered off screen, every element included</sub></td>
  </tr>
</table>

## Quick start

Requirements: Docker with Compose v2. Nothing else needs to be installed on the host.

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

Open <http://localhost>, create an account, a workspace and a board. A `.env` file is optional in development (safe
defaults); see [`.env.example`](.env.example).

| URL                                 | What                                     |
| ----------------------------------- | ---------------------------------------- |
| <http://localhost>                  | Web app (SSR, Vite HMR)                  |
| <http://localhost/api/docs>         | Swagger UI (not available in production) |
| <http://localhost/api/health/ready> | API readiness (PostgreSQL + Redis)       |
| <http://localhost:9001>             | MinIO console (dev only)                 |

Ports bound to `127.0.0.1` in development: PostgreSQL `5432`, Redis `6379`, API `4000`, MinIO `9000`/`9001`
(override with the `*_HOST_PORT` variables).

Source files are bind-mounted, so changes reload automatically. `node_modules`, build outputs and the generated Prisma
client live in container volumes — after changing dependencies or the database schema, rebuild and renew them:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build --renew-anon-volumes
```

### Production-like stack (HTTPS)

```bash
./infrastructure/scripts/generate-local-cert.sh   # self-signed certificate for local testing only
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

Production requires `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`,
`S3_PUBLIC_ENDPOINT`, `WEB_URL` and `JWT_ACCESS_SECRET` (≥ 32 characters); the stack refuses to start without them.
Only Nginx publishes ports (80 → 443 redirect, 443).

## Architecture

```mermaid
flowchart LR
  browser["Browser<br/>TanStack Start · React Konva<br/>Zustand · TanStack Query"]
  nginx["Nginx"]
  web["web<br/>SSR (Node)"]
  api["api<br/>NestJS modular monolith<br/>CQRS · Socket.IO"]
  pg[("PostgreSQL<br/>canvas, journal, outbox")]
  redis[("Redis<br/>presence, rate limits")]
  minio[("MinIO<br/>images")]

  browser -->|"HTTP"| nginx
  nginx -->|"/"| web
  nginx -->|"/api, /socket.io"| api
  nginx -->|"/storage (presigned)"| minio
  web -->|"SSR data"| api
  api --> pg
  api --> redis
  api --> minio
```

- **Backend** — one NestJS module per bounded context (identity, workspaces, boards, canvas, collaboration, assets),
  each with framework-free `domain/`, `application/` (CQRS commands and queries), `infrastructure/` and
  `presentation/` layers. Cross-module effects go through a transactional outbox.
- **Canvas sync** — the server is authoritative: clients send batches of element operations; each batch is committed
  atomically under a per-board row lock, gets the next board revision and is journaled for replay. Element versions
  detect conflicts; operation ids make retries idempotent. Commits are broadcast to the board room only after the
  transaction.
- **Frontend** — feature folders, TanStack Query for server state, Zustand for editor state, Konva layers with culling;
  the editor runs only in the browser.

Read more: [architecture](docs/ARCHITECTURE.md) · [domain model](docs/DOMAIN_MODEL.md) · [REST API](docs/API.md) ·
[WebSocket protocol](docs/WEBSOCKET_PROTOCOL.md) · [database](docs/DATABASE.md) · [ADRs](docs/adr/README.md)

## Development

Requirements: Node.js ≥ 24.15 (`nvm use`), pnpm 10.22 (`corepack enable`), Docker (PostgreSQL, Redis, MinIO and
integration tests).

```bash
pnpm install
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build   # what CI runs
```

| Command                                        | Description                                                                                     |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `pnpm dev`                                     | All apps in watch mode (web :3000, api :4000)                                                   |
| `pnpm test`                                    | Unit tests (Jest for the API, Vitest elsewhere)                                                 |
| `pnpm test:integration`                        | API integration tests with real PostgreSQL, Redis and MinIO (Testcontainers)                    |
| `pnpm --filter @board/web test:e2e`            | Playwright smoke tests against a production build of the web app                                |
| `pnpm --filter @board/web test:e2e:stack`      | Full-stack Playwright tests, incl. multi-user collaboration scenarios (needs the Compose stack) |
| `pnpm format` / `pnpm lint` / `pnpm typecheck` | Prettier, ESLint, TypeScript                                                                    |
| `docker compose exec api pnpm db:seed`         | Seed the database                                                                               |

Contributor guidance (architecture rules, gotchas, conventions) is in [`AGENTS.md`](AGENTS.md).

## Repository layout

```
apps/
  api/                 NestJS 12 modular monolith (CQRS, Prisma 7, Socket.IO, Pino)
  web/                 TanStack Start frontend (SSR, Router, Query, React Konva, Tailwind 4)
packages/
  contracts/           Zod schemas shared by REST and WebSocket (elements, operations, realtime events)
  api-client/          Typed HTTP client
  canvas-engine/       Framework-independent canvas math (viewport, geometry, hit tests, ordering, routing)
  ui/                  Shared React components (shadcn/ui)
  utils/               Small shared helpers
  eslint-config/       Shared ESLint flat config
  typescript-config/   Shared tsconfig presets
infrastructure/
  nginx/               Reverse proxy (dev HTTP, prod HTTPS)
  scripts/             Helper scripts
docs/                  Specification, plan, progress, architecture, API, ADRs
```

## Status

The MVP from the specification is complete, plus the advanced editor (groups, frames, clipboard, alignment, snapping,
minimap, connector routing) and per-board roles. Next: board invitations, share links and comments, then templates,
history and production readiness. The living plan is [`docs/IMPLEMENTATION_PLAN.md`](docs/IMPLEMENTATION_PLAN.md);
what was built and verified in each phase is in [`docs/PROGRESS.md`](docs/PROGRESS.md). The full specification is
[`docs/app-description.md`](docs/app-description.md).
