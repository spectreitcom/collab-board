# Postęp prac

Checklista faz: [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md).

## Faza 1 – Fundament projektu

### 1.1 Monorepo — ukończone (2026-12-01)

**Dodane:**

- Root: `package.json` (pnpm 10.22, Node >= 24, `engine-strict`), `pnpm-workspace.yaml` (`apps/*`, `packages/*`),
  `turbo.json` (`build`, `dev`, `lint`, `typecheck`, `test`, `test:integration`, `clean`).
- `packages/typescript-config`: `base.json` (strict, `noUncheckedIndexedAccess`), `node.json` (NodeNext),
  `nest.json` (dekoratory + metadata), `react.json` (Bundler, DOM, JSX), `library.json`.
- `packages/eslint-config`: fabryki flat config `base()`, `node()`, `react()` — type-aware `typescript-eslint`,
  `no-explicit-any`, `no-floating-promises`, React Hooks, `eslint-config-prettier`.
- Prettier (`.prettierrc.json`, `.prettierignore` — specyfikacja `docs/app-description.md` wyłączona z formatowania),
  `.editorconfig`, `.nvmrc`, `.npmrc`, rozszerzony `.gitignore`.

**Weryfikacja (uruchomione):**

| Komenda                                        | Wynik                                                                                      |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `pnpm install`                                 | OK (145 pakietów)                                                                          |
| `pnpm lint`                                    | OK — 1 zadanie (`@board/eslint-config`)                                                    |
| `pnpm format:check`                            | OK                                                                                         |
| `pnpm typecheck`                               | OK — 0 zadań (brak jeszcze pakietów TS)                                                    |
| Smoke test `react()` config na fixturze TS/TSX | Wykrywa `no-explicit-any`, `no-floating-promises`, `rules-of-hooks` zgodnie z oczekiwaniem |

**Uwagi / odstępstwa:**

- TypeScript 6.0.3 zamiast 7.0.2 (decyzja D5).
- Moduły: root i `eslint-config` są ESM (`"type": "module"`); format aplikacji (D2) rozstrzygany w kroku 1.3.

**Następny krok:** 1.2 — szkielety pakietów współdzielonych (`contracts`, `canvas-engine`, `utils`, `ui`, `api-client`).

### 1.2 Pakiety współdzielone — ukończone (2026-12-01)

**Strategia budowania:** `contracts`, `utils`, `canvas-engine`, `api-client` są kompilowane `tsc` do ESM w `dist/`
(NodeNext, rozszerzenia `.js` w importach). Node 24 ładuje je zarówno przez `import`, jak i `require()` (`require(esm)`),
więc działają niezależnie od formatu modułów API (D2). `ui` jest pakietem źródłowym (TSX konsumowane bezpośrednio przez Vite).

**Dodane:**

- `@board/utils` — `assertNever`, `invariant`/`InvariantError`, `clamp`.
- `@board/contracts` — Zod 4: `WorkspaceRole`, `BoardRole`, `BoardVisibility`, `BoardStatus`, `CanvasElementType`,
  `CanvasOperationType` (wartości ze spec sekcje 8–12), `IdSchema` (UUID), `RevisionSchema` (BigInt jako string dziesiętny),
  `CursorPageQuerySchema` / `cursorPageSchema`, `ErrorResponseSchema` + `ErrorCode`, `HealthCheckResponseSchema`.
- `@board/canvas-engine` — typy `Point`/`Size`/`Rect`/`Viewport`, `worldToScreen`, `screenToWorld`, `zoomAt`
  (zoom względem kursora), `panBy`, `clampZoom` (konfigurowalne limity), `visibleWorldRect`.
- `@board/api-client` — `createHttpClient` (base URL, query, bearer token, `credentials: 'include'`, walidacja odpowiedzi Zod),
  `ApiError` normalizujący błędy API, sieciowe i niezgodne z kontraktem. Rotacja refresh tokenu — Faza 2.
- `@board/ui` — `cn()`, `Button` (shadcn/ui, `asChild`), `globals.css` z tokenami (Tailwind 4, `@source`, dark mode),
  `components.json` dla CLI shadcn. Paleta tymczasowa — identyfikacja wizualna w fazie frontendu.

**Weryfikacja (uruchomione):**

| Komenda                                          | Wynik                                                                                    |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `pnpm install`                                   | OK                                                                                       |
| `pnpm build`                                     | OK — 4 pakiety                                                                           |
| `pnpm typecheck`                                 | OK — 7 zadań                                                                             |
| `pnpm lint`                                      | OK — 8 zadań, 0 ostrzeżeń                                                                |
| `pnpm test`                                      | OK — 33 testy w 5 pakietach (utils 6, contracts 12, canvas-engine 8, api-client 4, ui 3) |
| `pnpm format:check`                              | OK                                                                                       |
| Import `dist/` z Node (ESM `import` i `require`) | OK                                                                                       |

**Uwagi / odstępstwa:**

- `jsdom` 29.1.1 zamiast 31.x — 30+ wymaga Node ≥ 24.15, lokalnie jest 24.4.1. Po aktualizacji lokalnego Node można podbić.
- `react-refresh/only-export-components` wyłączone dla `packages/ui/src/components` (konwencja shadcn: eksport wariantów obok komponentu).

**Następny krok:** 1.3 — backend `apps/api` (NestJS 12, CQRS, Pino, Prisma, Redis, health, Swagger, Jest + Testcontainers).

### 1.3 Backend `apps/api` — ukończone (2026-12-01)

**Dodane:**

- NestJS 12.6 (Express), `@nestjs/cqrs` (`CqrsModule.forRoot()`), `nestjs-pino` (JSON w produkcji, `pino-pretty` w dev,
  redakcja nagłówków autoryzacji/cookies i pól z tokenami, `x-request-id` przyjmowany lub generowany, health wyłączony z access logów).
- `AppConfigModule` — walidacja env schematem Zod przy starcie (`NODE_ENV`, `API_PORT`, `LOG_LEVEL`, `DATABASE_URL`, `REDIS_URL`, `WEB_URL`), typowany `AppConfig`.
- Kernel domeny `src/shared/domain` (bez zależności od Nest): `AggregateRoot` (zbiera zdarzenia), `DomainEvent`,
  `DomainException` (kategoria + `reason`).
- `GlobalExceptionFilter` — każdy błąd → kontrakt `ErrorResponse` (kategoria domenowa → HTTP, `VERSION_CONFLICT` → 409,
  szczegóły z `ValidationPipe`, ukrywanie treści błędów 500, `correlationId`). Kontrakt rozszerzony o opcjonalne pole `reason`.
- Pipeline HTTP (`configureApp`, współdzielony z testami): prefiks `/api`, wersjonowanie URI (`/api/v1/...`),
  globalny `ValidationPipe` (whitelist), CORS dla `WEB_URL`, shutdown hooks, Swagger `/api/docs` + `/api/docs-json` poza produkcją.
- Prisma 7.10.1: `prisma.config.ts`, `prisma/schema/schema.prisma` (generator CJS + datasource), adapter `pg`, `PrismaService`, szkielet `seed.ts`.
- `RedisService` (ioredis 6, lazy connect, zamykanie przy shutdown).
- Moduł `health`: `GET /api/health/live`, `GET /api/health/ready` (PostgreSQL + Redis, timeout 1 s, 503 przy awarii).
- Jest 30 + ts-jest (unit, `*.spec.ts`), Testcontainers (`*.int-spec.ts`, PostgreSQL 18 + Redis 8).
- ADR-001 (monorepo, formaty modułów, wersje narzędzi), ADR-005 (PostgreSQL + Prisma 7).

**Weryfikacja (uruchomione, Node 24.23.0):**

| Komenda                                                        | Wynik                                                                                                                  |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `pnpm build`                                                   | OK — 5 zadań                                                                                                           |
| `pnpm typecheck`                                               | OK — 8 zadań                                                                                                           |
| `pnpm lint`                                                    | OK — 9 zadań, 0 problemów                                                                                              |
| `pnpm test`                                                    | OK — API 12 testów + pakiety współdzielone (33)                                                                        |
| `pnpm --filter @board/api test:integration`                    | OK — 5 testów (live, ready, kontrakt 404 z correlation id, OpenAPI, 503 po zatrzymaniu Redis)                          |
| `pnpm format:check`                                            | OK                                                                                                                     |
| `node dist/main` (NODE_ENV=production) na kontenerach PG/Redis | `live` 200, `ready` 200, 404 w kontrakcie z `correlationId: smoke-1`, `/api/docs-json` 404, łagodne wyjście po SIGTERM |

**Uwagi / odstępstwa:**

- Node podniesiony do ≥ 24.15 (D6) — `@nestjs/schematics` 12 nie instaluje się na 24.4. Zainstalowano Node 24.23.0 przez nvm;
  globalny `/usr/local/bin/node` (24.4.1) nie został zmieniony — w terminalu użyj `nvm use`. `jsdom` podbity z powrotem do 31.0.1.
- API w CommonJS, pakiety współdzielone w ESM (D2, ADR-001).
- Ścieżki health są pod `/api/health/*` (spec: `/health/*`), bo Nginx kieruje `/api/` do API bez przepisywania ścieżek.
- ESLint zamiast `oxlint` z szablonu Nest (spec wymaga ESLint).
- `@nestjs/terminus` nie został użyty — dwa proste probe'y nie uzasadniają dodatkowej zależności.
- Smoke test wykrył nieaktualny klient Prisma po zmianie generatora (Jest go nie wyłapał). `build` uruchamia teraz zawsze `prisma generate`.

**Następny krok:** 1.4 — frontend `apps/web` (TanStack Start, Router, Query, Tailwind 4, shadcn/ui, Vitest, Playwright).

### 1.4 Frontend `apps/web` — ukończone (2026-12-01)

**Dodane:**

- TanStack Start 1.170 + Router 1.170 + Query 5.108 (`@tanstack/react-router-ssr-query`), Vite 8, `@vitejs/plugin-react` 6.
  Konfiguracja wg oficjalnego przykładu `start-basic-react-query`. `getRouter()` tworzy nowy `QueryClient` na każde żądanie SSR.
- Produkcja: `vite build` → `dist/server/server.js` + `dist/client`, serwowane przez `srvx` (`pnpm start`, port z `PORT`).
- Dev: `vite dev` na porcie 3000, proxy `/api` → `API_PROXY_TARGET` (domyślnie `http://localhost:4000`) na potrzeby pracy bez Nginx.
- Tailwind 4 przez `@tailwindcss/vite`; `app.css` importuje tokeny z `@board/ui/globals.css`. Motyw sterowany klasą `.dark`.
- `resolveApiBaseUrl()` — w przeglądarce `/api/` z tego samego originu, w SSR `API_INTERNAL_URL` (bezpośrednio do kontenera API).
- `apiClient` (`@board/api-client`) i `healthQueryOptions` → komponent `ApiStatus` (sprawdza `/api/health/ready` w przeglądarce co 30 s).
- Trasy: `/` (strona startowa), `/login` (jawny placeholder — logowanie w Fazie 2, bez atrapy formularza), 404 (status HTTP 404 w SSR),
  `RouteErrorBoundary` (bez szczegółów błędu w produkcji). `AppShell` z nagłówkiem. Favicon SVG.
- `src/routeTree.gen.ts` jest generowany przez plugin i commitowany (typecheck/CI bez builda); wyłączony z lint/format.

**Poprawka w `@board/api-client`:** klient zapamiętywał `globalThis.fetch` w chwili utworzenia, więc podmiany `fetch` (testy, instrumentacja)
nie działały. Teraz `fetch` jest odczytywany przy każdym wywołaniu; dodano test regresyjny (api-client: 5 testów).

**Weryfikacja (uruchomione, Node 24.23.0):**

| Komenda                             | Wynik                                                                                                 |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `pnpm build`                        | OK — 6 zadań (w tym `@board/web`)                                                                     |
| `pnpm typecheck`                    | OK — 10 zadań                                                                                         |
| `pnpm lint`                         | OK — 11 zadań, 0 problemów                                                                            |
| `pnpm test --force`                 | OK — 10 zadań (web 4, api 12, api-client 5, contracts 12, canvas-engine 8, utils 6, ui 3)             |
| `pnpm --filter @board/web test:e2e` | OK — 4 testy Playwright (SSR HTML, hydratacja + status API, nawigacja do `/login`, 404)               |
| `pnpm format:check`                 | OK                                                                                                    |
| `curl` na buildzie produkcyjnym     | `/` 200 z treścią SSR i `lang="en"`, `/login` 200, `/nope` 404, `favicon.svg` 200, łagodne zamknięcie |
| Zrzuty ekranu (jasny / ciemny)      | Poprawione: pigułka statusu rozciągała się na całą szerokość                                          |

**Uwagi / odstępstwa:**

- Interfejs aplikacji po angielsku (spec nie określa języka UI).
- Zainstalowano Chromium dla Playwright (`~/Library/Caches/ms-playwright`).
- Zustand, Immer, TanStack Form i Zod we frontendzie dochodzą z pierwszymi funkcjami, które ich używają (Fazy 2 i 4); ADR-011 razem z nimi.
- Połączenie web ↔ API przez Nginx (`ApiStatus` = „API operational”) zostanie zweryfikowane w kroku 1.5 (Docker Compose).

**Następny krok:** 1.5 — infrastruktura Docker (Compose dev/prod, Nginx, PostgreSQL, Redis, MinIO, migrate, Dockerfile multi-stage, `.env.example`).

### 1.5 Infrastruktura Docker — ukończone (2026-12-01)

**Dodane:**

- `apps/api/Dockerfile`, `apps/web/Dockerfile` — multi-stage (`fetch` → `dev` → `build` → `runtime`; API także `migrate`), kontekst = root
  monorepo, cache store pnpm (`pnpm fetch` zależy tylko od lockfile), runtime jako użytkownik `node`, `HEALTHCHECK`.
  - API runtime: `pnpm deploy --prod --no-optional` (bez Prisma CLI — `@prisma/client` rozwiązuje opcjonalny peer `prisma` jako optional dependency).
  - Web runtime: tylko `dist/` + `srvx`; SSR bundluje wszystkie zależności (`ssr.noExternal` wyłącznie przy `vite build`).
  - Rozmiary obrazów: API 486 MB (z czego ~200 MB to `node_modules`, w tym ~70 MB runtime Prismy), web 242 MB (prawie w całości bazowy Node).
- `docker-compose.yml` (bazowy, obrazy produkcyjne): `postgres` 18, `redis` 8, `minio`, `minio-init` (bucket), `migrate`, `api`, `web`, `nginx`;
  healthchecki wszystkich usług, `depends_on` z warunkami (`api` czeka na migracje i bucket), sieć projektu, wolumeny trwałe.
- `docker-compose.dev.yml`: target `dev`, bind mount repo + anonimowe wolumeny na `node_modules`/`dist`/kod generowany, `turbo dev`
  (aplikacja + pakiety w watch), porty debug na `127.0.0.1`, osobne tagi obrazów (`board/*:dev`).
- `docker-compose.prod.yml`: wymagane sekrety (`${VAR:?}`), `restart: unless-stopped`, Nginx z TLS (80 → 301 → 443), brak portów DB/Redis.
- Nginx: wspólne `includes/` (upstreamy, routing, nagłówki proxy z `X-Request-Id`), `default.conf` (HTTP), `prod.conf`
  (TLS 1.2/1.3, HTTP/2, HSTS, `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `server_tokens off`).
- `infrastructure/scripts/generate-local-cert.sh` — certyfikat self-signed do lokalnego testu produkcji (katalog `certs/` w `.gitignore`).
- `.env.example` — wszystkie zmienne z sekcji 31 spec + porty, MinIO, TLS. `README.md` z instrukcją uruchomienia.

**Weryfikacja (uruchomione):**

| Sprawdzenie                                                                   | Wynik                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build`   | wszystkie usługi `healthy`, `migrate` i `minio-init` zakończone kodem 0                                                                                                                                                                                                                                                                                                      |
| Routing przez Nginx (dev)                                                     | `/` 200 SSR, `/login` 200, `/nope` 404, `/api/health/ready` 200 (db+redis ok), 404 API w kontrakcie z `correlationId`, `/api/docs-json` 200, `/storage/minio/health/live` 200, anonimowy listing bucketu 403, WebSocket upgrade (HMR) 101                                                                                                                                    |
| Przeglądarka (dev)                                                            | `ApiStatus` = „API operational”, brak błędów w konsoli                                                                                                                                                                                                                                                                                                                       |
| Hot reload                                                                    | zmiana w `apps/web/src/routes/index.tsx` widoczna od razu; zmiana w `health.service.ts` widoczna po ~4 s (zmiany cofnięte)                                                                                                                                                                                                                                                   |
| Komendy ze spec                                                               | `docker compose run --rm migrate` („No pending migrations”), `exec api pnpm db:seed`, `exec api pnpm test` (12), `exec web pnpm test` (4)                                                                                                                                                                                                                                    |
| Stack prod (osobny projekt, losowe sekrety, cert self-signed)                 | wszystkie usługi `healthy`; HTTP 301 → HTTPS; HTTPS 200 przez HTTP/2; `ready` ok; Swagger 404; nagłówki bezpieczeństwa obecne; TLS 1.1 odrzucony; PostgreSQL/Redis niedostępne z hosta; procesy jako `node`; brak Prisma CLI/TypeScript w runtime; `restart=unless-stopped`; `stop` → kod wyjścia 0 (API natychmiast, web 2 s). Projekt testowy usunięty razem z wolumenami. |
| `pnpm build/typecheck/lint/test`, `format:check`, e2e (4), integracja API (5) | OK                                                                                                                                                                                                                                                                                                                                                                           |

**Problemy znalezione i naprawione w trakcie:**

- Oficjalne obrazy MinIO (`minio/minio`, `minio/mc`, także quay.io) nie są już publikowane. Użyto `cgr.dev/chainguard/minio`
  i `minio-client` (MinIO budowany ze źródeł przez Chainguard), przypięte po digeście. Technologia bez zmian (MinIO), zmienione tylko źródło obrazu.
  Darmowy tag Chainguard to wyłącznie `latest` — aktualizacja = zmiana digestu. Do opisania w ADR-013 (Faza 9).
- Healthcheck MinIO: obraz nie ma `curl`/`wget`/`grep` — probe na wbudowanych poleceniach bash (`/dev/tcp`, HTTP/1.1 z `Host`).
- Turborepo 2 (tryb strict) nie przekazywał `DATABASE_URL` itd. do zadań `dev` — dodano `passThroughEnv` (poza hashem cache).
- `ssr.noExternal: true` psuł serwer deweloperski Vite (CJS w runnerze ESM) — ograniczone do `vite build`.
- `nest start` z `deleteOutDir` nie może usunąć katalogu będącego wolumenem — `apps/api/dist` nie jest osobnym wolumenem.
- Obrazy dev i prod miały te same nazwy, przez co `docker compose run --rm migrate` uruchomił obraz dev — rozdzielone tagi, jawna komenda `migrate`.
- Stała nazwa sieci `board` blokowała równoległe projekty Compose — sieć nazywana per projekt.

**Uwagi / odstępstwa:**

- Presigned URL przez `/storage/`: Nginx obcina prefiks ścieżki, a podpis S3 obejmuje ścieżkę i host — podpisane URL-e dla
  `S3_PUBLIC_ENDPOINT=http://localhost/storage` nie przejdą weryfikacji. Do rozstrzygnięcia w Fazie 9 (np. osobny host `storage.*` dla MinIO). Zapisane jako ryzyko.
- Kopie zapasowe bazy i object storage (wymaganie produkcyjne) — Faza 11.
- `pnpm` w kontenerach przez corepack (wersja 10.22.0, zgodna z `packageManager`).

**Następny krok:** 1.6 — CI (GitHub Actions) i dokumentacja (`AGENTS.md`, `docs/ARCHITECTURE.md`, szkielety pozostałych dokumentów, ADR-002…004, 006, 014).

### 1.6 CI i dokumentacja — ukończone (2026-12-01)

**Dodane:**

- `.github/workflows/ci.yml` (push na `main` + pull requesty, `concurrency`, `permissions: contents: read`), joby:
  `quality` (format, lint, typecheck, unit, build), `integration` (Testcontainers), `e2e` (Playwright + raport przy błędzie),
  `docker` (matrix: api runtime, api migrate, web runtime; buildx z cache GHA, bez push), `compose` (stack bazowy + smoke test przez Nginx).
  Akcje: checkout v7, setup-node v7 (`.nvmrc`, cache pnpm), pnpm/action-setup v6 (wersja z `packageManager`), setup-buildx v4, build-push v7, upload-artifact v7.
- `AGENTS.md` — zasady pracy, komendy, reguły architektury, pułapki (formaty modułów, Prisma, turbo env, wolumeny Docker).
- `docs/ARCHITECTURE.md`, `docs/DOMAIN_MODEL.md`, `docs/DATABASE.md`, `docs/API.md`, `docs/WEBSOCKET_PROTOCOL.md` (żywe dokumenty; stan faktyczny + plan).
- ADR-002 (modular monolith), ADR-003 (DDD + Clean Architecture), ADR-004 (CQRS), ADR-006 (Konva), ADR-014 (uwierzytelnianie), indeks `docs/adr/README.md`.

**Zmiana decyzji D3 (ADR-014):** oba tokeny (access + refresh) w ciasteczkach HttpOnly z ochroną CSRF zamiast access tokenu w pamięci
frontendu. Powód: spec wymaga HttpOnly cookies (sekcja 29) i przekazywania ciasteczek przy SSR (sekcja 21) — token w pamięci przeglądarki
nie jest dostępny podczas renderowania na serwerze.

**Weryfikacja (uruchomione):**

| Sprawdzenie                                                                                                           | Wynik                                                                                  |
| --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `actionlint` (obraz `rhysd/actionlint`)                                                                               | 0 problemów                                                                            |
| Job `quality` na czystej kopii plików śledzonych przez git (bez `node_modules`, `dist`, kodu generowanego), `CI=true` | `install --frozen-lockfile`, `format:check`, `lint`, `typecheck`, `test`, `build` — OK |
| Job `integration` na czystej kopii                                                                                    | 5 testów OK                                                                            |
| Job `compose` (stack bazowy)                                                                                          | `ready` ok, SSR ok, 404 ok                                                             |
| Job `docker` / `e2e`                                                                                                  | odpowiedniki uruchomione wcześniej w krokach 1.5 / 1.4 — OK                            |
| Kryteria akceptacji Fazy 1 (`up --build` dev, SSR, `ready` 200, lint/typecheck/test/build, format)                    | OK                                                                                     |

**Incydent:** lokalne odtworzenie kroku sprzątającego joba `compose` (`docker compose -f docker-compose.yml down -v`) usunęło wolumeny
projektu `board`, które współdzieli stack dev (`board_postgres-data`, `board_redis-data`, `board_minio-data`). Nie było w nich danych
(brak tabel i migracji, pusty bucket i Redis); wolumeny zostały odtworzone przy kolejnym `up`. Zapobieganie: job `compose` używa
teraz `COMPOSE_PROJECT_NAME=board-ci`; ostrzeżenie o `down -v` dopisane do `AGENTS.md`.

**Niezweryfikowane:** uruchomienie workflow na GitHub Actions — repozytorium nie ma remote'a ani commitów.

## Faza 1 — podsumowanie

Ukończona 2026-12-01. Monorepo (pnpm + Turborepo), 5 pakietów współdzielonych, API NestJS 12 (CQRS, Prisma 7, Redis, Pino, health),
frontend TanStack Start (SSR), pełny stack Docker (dev z hot reload, prod z HTTPS), CI, dokumentacja i 7 ADR-ów.
Testy: 50 jednostkowych (API 12, web 4, api-client 5, contracts 12, canvas-engine 8, utils 6, ui 3), 5 integracyjnych, 4 E2E.

**Następny krok:** Faza 2 — uwierzytelnianie (domena Identity, rejestracja, logowanie, rotacja refresh tokenów, sesje, guardy, chronione trasy).

## Faza 2 – Uwierzytelnianie — ukończona (2026-12-01)

**Backend (`apps/api/src/modules/identity`):**

- Domena (bez frameworków): `User`, `Session` (rotacja refresh tokenu: `rotated` / `concurrent` w oknie 15 s / `reuse-detected` → unieważnienie),
  VO `Email`, `DisplayName`, `Password`, `PasswordHash`, `UserId`, `SessionId`, zdarzenia, wyjątki domenowe (nowa kategoria `UNAUTHENTICATED` → 401).
- Aplikacja (CQRS): `RegisterUser` (konto + pierwsza sesja w jednej transakcji), `LoginUser` (dummy Argon2 dla nieznanych adresów),
  `RefreshSession`, `LogoutUser` (idempotentny), `UpdateUserProfile`, `ChangePassword` (wylogowuje inne sesje), `RevokeSession` (ochrona IDOR),
  zapytania `GetCurrentUser`, `GetUserSessions`. Wspólne porty `TransactionManager` (Prisma + AsyncLocalStorage) i `Clock`.
- Infrastruktura: Prisma (`users`, `sessions`, migracja `identity`; P2002 → 409), Argon2id (parametry OWASP), JWT HS256 (`@nestjs/jwt`,
  issuer/audience), tokeny odświeżania `<sessionId>.<32 B base64url>` z SHA-256, deny-lista sesji w Redis, storage throttlera w Redis (skrypt Lua).
- HTTP: `/api/v1/auth/{csrf,register,login,refresh,logout}`, `/api/v1/users/me` (+ `password`, `sessions`, `sessions/:id`); globalne guardy
  rate limit → CSRF → token (domyślnie wymagane logowanie, `@Public()`); Helmet, `cookie-parser`, `trust proxy`.
- Konfiguracja: `JWT_ACCESS_SECRET` (≥ 32 znaki), `ACCESS_TOKEN_TTL`, `REFRESH_TOKEN_TTL`, `COOKIE_SECURE`, `RATE_LIMIT_PER_MINUTE`,
  `AUTH_RATE_LIMIT_PER_MINUTE` (Compose, `.env.example`, `turbo.json`).

**Kontrakty i klient:** `@board/contracts` — schematy auth (wspólne reguły pól, nazwy ciasteczek, nagłówek CSRF); `@board/api-client` —
CSRF, nagłówki SSR, single-flight refresh z jedną ponowną próbą (bez odświeżania przy błędach domenowych), typowane `createAuthApi` / `createUsersApi`.

**Frontend:** `/register`, `/login` (bezpieczny `redirect`), `/dashboard`, `/settings/profile`, `/settings/security` (zmiana hasła, sesje),
menu użytkownika; sesja przez server function `fetchSession` (przekazuje ciasteczka, odświeża sesję i przekazuje nowe `Set-Cookie`);
`_authenticated` przekierowuje gości (także w SSR: 307); middleware CSRF TanStack Start dla server functions; `@board/ui`: `Input`, `Label`, `Card`.

**Weryfikacja (uruchomione):**

| Sprawdzenie                                                                                 | Wynik                                                                            |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `pnpm format:check`, `lint` (11), `typecheck` (10), `build` (6)                             | OK                                                                               |
| `pnpm test --force`                                                                         | OK — API 76, web 15, api-client 12, contracts 18, ui 4, canvas-engine 8, utils 6 |
| `pnpm test:integration` (Testcontainers)                                                    | OK — 24 (health 6, auth flow 16, rate limit 2)                                   |
| Playwright smoke (build produkcyjny web)                                                    | OK — 5                                                                           |
| Playwright full-stack na stacku dev                                                         | OK — 7/7, trzy kolejne przebiegi                                                 |
| Playwright full-stack na obrazach produkcyjnych (projekt `board-ci`, migracja w kontenerze) | OK — 7/7                                                                         |
| `actionlint`                                                                                | OK (job `compose` uruchamia teraz testy full-stack)                              |
| Ręcznie w przeglądarce (dev)                                                                | rejestracja, błędne hasło, logowanie, ustawienia bezpieczeństwa, wylogowanie     |

**Znalezione i naprawione w trakcie:**

- Formularze bez `method` wysłane przed hydratacją robiły GET z hasłem w URL — wszystkie formularze mają `method="post"`.
- Testy E2E klikały przed hydratacją (zimny serwer Vite) — znacznik `html[data-hydrated]` i oczekiwanie w testach.
- Nowe zmienne auth nie docierały do API w kontenerze dev (tryb strict Turborepo) — dopisane do `passThroughEnv`.
- Podmiana w kernelu (kategoria `UNAUTHENTICATED`) nie zastosowała się przez sformatowany plik; wyłapał to `typecheck`.
- Dwa razy zapisałem pliki w złym katalogu przez brak `cd` (plik `hooks.ts` w roocie repo, komponenty nie powstały) — przeniesione/odtworzone; od tej pory `cd … || exit 1`.

**Odstępstwa / odłożone:**

- Reset hasła (spec: `RequestPasswordResetCommand`, `ResetPasswordCommand`, `PasswordResetToken`) odłożony — wymaga wysyłki e-maili; plan: Faza 8.
- Ciasteczko refresh ma ścieżkę `/` (nie tylko endpoint refresh), aby SSR mógł odświeżać sesję — opisane w ADR-014.
- Nieznane trasy API zwracają 404 także anonimowym (guardy działają tylko na dopasowanych trasach) — bez wycieku informacji.

**Następny krok:** Faza 3 — Workspaces i Boards (członkostwo i role, tablice, ulubione, polityki uprawnień, transactional outbox, dashboard).

## Faza 3 – Workspaces i Boards — ukończona (2026-12-01)

**Backend:**

- `modules/workspaces`: agregaty `Workspace` (członkowie, dokładnie jeden OWNER, `version`) i `WorkspaceInvitation`
  (token 32 B, w bazie tylko SHA-256, ważność 7 dni, akceptuje tylko adresat); komendy Create/Rename/Delete, Invite/Revoke/
  Accept, ChangeRole, Remove (= Leave dla siebie), TransferOwnership; zapytania o listę, szczegóły, członków i zaproszenia.
- `modules/boards`: agregat `Board` (tylko metadane), `BoardAccessPolicy` (sekcja 12: właściciel → OWNER, owner/admin
  workspace → OWNER, member → VIEWER, guest → brak; prywatne tylko dla właściciela; zarchiwizowane tylko do odczytu),
  komendy Create/Update (z `expectedVersion`)/Lifecycle (archive/restore/delete)/Duplicate/Favorite, zapytania Get/List
  (workspace, wyszukiwanie, ulubione, ostatnie); `BoardCanvasState` (rewizja 0) tworzony w tej samej transakcji.
- Transactional outbox (ADR-015): `outbox_events`, `PrismaOutbox` (tylko w transakcji), `OutboxProcessor`
  (`FOR UPDATE SKIP LOCKED`, handler i status w jednej transakcji, backoff 1 s → 5 min, 8 prób → `FAILED`),
  `correlationId`/`causationId` z `RequestContext` (AsyncLocalStorage). Pierwszy konsument: usunięcie workspace → tablice `DELETED`.
- Porty międzymodułowe (`UserDirectory`, `WorkspaceDirectory`, `SecureTokens`); `UserId` i `Email` przeniesione do kernela.
- Migracja `20261201163902_workspaces_boards_outbox`; nowa zmienna `OUTBOX_POLL_INTERVAL_MS` (Compose, `.env.example`, `turbo.json`).

**Kontrakty / klient / UI:** schematy `workspaces` i `boards` w `@board/contracts`, typowane endpointy w `@board/api-client`,
`Dialog` (Radix, `@radix-ui/react-dialog` 1.3.1 przypięty) i `Select` w `@board/ui`.

**Frontend:** dashboard (workspace'y, ostatnie i ulubione tablice), `/workspaces/$id` (tablice, członkowie i zaproszenia,
ustawienia z usuwaniem po wpisaniu nazwy), `/boards/$id` (szczegóły, edycja, archiwizacja, duplikacja; edytor canvas jawnie
oznaczony jako Faza 4), `/favorites`, `/recent`, `/invitations/$token` (akceptacja). Ciasteczka po odświeżeniu sesji w SSR są
przekazywane do kolejnych zapytań tego samego requestu (`request-cookies.ts`).

**Zmiany w tej sesji (po przeglądzie kodu):**

- Sprawdzenie członkostwa przy `GET /workspaces/:id/boards` przeniesione z `BoardsController` do `BoardViews.list`
  (warstwa aplikacji); wyjątek `BoardWorkspaceNotFoundException` w domenie modułu. Dopisana asercja w teście integracyjnym.
- Dokumentacja: ADR-015 (nowy), notatki implementacyjne w ADR-002/003/004, ADR-014 i indeks ADR, `API.md` (24 endpointy),
  `DATABASE.md` (tabele workspaces/boards/outbox, inspekcja błędnych zdarzeń), `DOMAIN_MODEL.md` (Workspaces, Boards).

**Weryfikacja (uruchomione):**

| Sprawdzenie                                                                     | Wynik                                                                             |
| ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `pnpm format:check`, `lint` (11), `typecheck` (10), `build` (6)                 | OK                                                                                |
| `pnpm test`                                                                     | OK — API 110, web 15, api-client 12, contracts 22, ui 5, canvas-engine 8, utils 6 |
| `pnpm test:integration` (Testcontainers)                                        | OK — 41 (m.in. `workspaces-boards` i `outbox`)                                    |
| Playwright smoke (build produkcyjny web)                                        | OK — 5                                                                            |
| Playwright full-stack na stacku dev (`e2e/stack`: auth 7 + workspaces/boards 5) | OK — 12/12, trzy kolejne przebiegi                                                |

**Odstępstwa / odłożone:**

- Kilka komend ze spec połączonych w jedną (opisane w ADR-004): `UpdateBoard`, `ChangeBoardLifecycle`, `SetBoardFavorite`,
  `ListBoards`; `LeaveWorkspace` = `RemoveWorkspaceMember` na sobie. Zdarzenia mają nazwy ze specyfikacji.
- Dodatkowe endpointy spoza sekcji 20: `POST /workspaces/:id/ownership`, `DELETE /workspaces/:id/invitations/:id`,
  `POST /invitations/:token/accept`, `GET /boards` (wyszukiwanie/ulubione/ostatnie).
- Widoczność `SHARED_LINK` odrzucana (`UNSUPPORTED_BOARD_VISIBILITY`) do Fazy 8 (linki udostępniania).
- Duplikacja kopiuje tylko metadane — kopiowanie elementów z nowymi ID i remapowaniem referencji w Fazie 5.
- Inspekcja błędnych zdarzeń outboxa przez SQL (brak roli administratora platformy); retencja przetworzonych zdarzeń — Faza 11.
- Zaproszenia bez e-maili: token pokazywany raz zapraszającemu (link do skopiowania).

**Uwaga operacyjna:** przed testami full-stack zatrzymano (`docker stop`, wolumeny zachowane) pozostawiony stack `board-ci`
z weryfikacji Fazy 2, który zajmował port 80.

**Następny krok:** Faza 4 — rdzeń silnika canvas (transformacje, viewport, hit-testing, store edytora, React Konva, podstawowe elementy).

## Faza 4 – Rdzeń silnika canvas — ukończona (2026-12-01)

Gałąź `feat/canvas-engine`. Stan wyłącznie lokalny (bez persystencji — Faza 5).

**`@board/canvas-engine`** (czysty TS, TDD): geometria obróconych boxów (`Box`: obrót wokół lewego górnego rogu jak w
Konva), bounding boxy, `toLocal`, hit-testing (prostokąt, elipsa, romb, trójkąt; tolerancja), zaznaczanie prostokątem,
`applyScale` / `constrainTransformBox` / `resizeKeepingRatio` / `rotateAroundCenter` / `snapRotation` / `snapToGrid`,
klucze porządku (`fractional-indexing` 4.0.0, decyzja D4): porównanie po code unit + id, `reorder`
(front/back/forward/backward — nowe klucze tylko dla przesuniętych), rebalance przy kolizji lub kluczu > 32 znaki,
`keyAbove` / `keysAbove`; viewport: `zoomBy`, `zoomToFit`; siatka adaptacyjna, culling i kafelkowany `cullRegion`.

**`@board/contracts`:** schemat elementu canvas (sekcja 10.3) jako unia dyskryminowana dla `STICKY_NOTE`, `TEXT`,
`RECTANGLE`, `ELLIPSE`, `DIAMOND`, `TRIANGLE`; reguły z 10.13 (skończone współrzędne w ±1 000 000, minimalne wymiary per
typ, krycie 0–1, obrót [0, 360), klucze alfanumeryczne).

**Frontend (`features/canvas`):**

- Store'y Zustand 5 + Immer: `useCanvasStore` (elementy po id, pochodna kolejność, sesja z `canEdit`),
  `useViewportStore`, `useSelectionStore`, `useToolStore` (narzędzie, Spacja, maszyna stanów interakcji).
- Narzędzia wg kontraktu `CanvasTool`: select (klik, Shift, marquee), hand, tworzenie notatki/tekstu/kształtów
  (klik = domyślny rozmiar, przeciągnięcie = rysowanie, Shift = kwadrat). Komendy edytora jako jedyna ścieżka zapisu
  (tylko do odczytu, blokady, limity kontraktu).
- React Konva: warstwy siatki, elementów (culling) i zaznaczenia (`Transformer`: resize, Shift = proporcje, Alt = od
  środka, obrót z przyciąganiem co 45°), podgląd marquee/rysowania; przeciąganie wielu elementów; zoom kółkiem do kursora,
  pinch, pan Spacją/środkowym przyciskiem/hand tool.
- Edycja tekstu w `textarea` nad elementem (wyrównanie w pionie jak na canvasie, pola tekstowe rosną z treścią, puste
  pola tekstowe są usuwane); lewy toolbar, panel właściwości (kolor, krycie, pozycja/rozmiar z blokadą proporcji, obrót
  wokół środka, kolejność warstw, blokada, duplikat, usuwanie), kontrolki zoomu (−, %, +, dopasuj).
- Skróty (sekcja 25): V, H, N, T, R, O, Delete/Backspace, Escape, strzałki (Shift = 10 px), Ctrl/⌘ + A / D,
  Ctrl/⌘ + [ / ] (+ Shift), Ctrl/⌘ + = / − / 0, Shift + 1; nie działają podczas pisania; Spacja nie przejmuje
  sfokusowanych przycisków; kliknięcia w toolbar nie zabierają fokusu.
- Ukryta lista „Board elements” dla czytników ekranu (z geometrią w `data-*` dla testów E2E).
- Trasy: `/boards/$boardId` to pełnoekranowy edytor (ładowany leniwie w `ClientOnly`, Konva nigdy w SSR), szczegóły
  tablicy przeniesione do `/boards/$boardId/settings`; nagłówek edytora jawnie informuje: „Local draft — changes are not
  saved yet”. Tablice zarchiwizowane i dla widzów otwierają się tylko do odczytu.
- Zależności (przypięte, peer deps sprawdzone): `konva` 10.12.0, `react-konva` 19.3.2, `zustand` 5.1.0, `immer` 11.2.14,
  `fractional-indexing` 4.0.0. Konva i edytor są tylko w leniwym chunku `board-editor` (391 kB, 122 kB gzip).

**Weryfikacja (uruchomione):**

| Sprawdzenie                                                                          | Wynik                                                                              |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| `pnpm format:check`, `lint` (12), `typecheck` (11), `build` (6)                      | OK                                                                                 |
| `pnpm test --force`                                                                  | OK — API 110, web 48, canvas-engine 59, contracts 28, api-client 12, ui 5, utils 6 |
| `pnpm test:integration`                                                              | OK — 41                                                                            |
| Playwright smoke (build produkcyjny web)                                             | OK — 5                                                                             |
| Playwright full-stack, stack dev                                                     | OK — 19/19 (auth 7, workspaces/boards 5, edytor 7)                                 |
| Playwright full-stack, obrazy produkcyjne (`board-ci` na porcie 8080), dwa przebiegi | OK — 19/19                                                                         |
| Wydajność, 512 elementów (prod)                                                      | pan / zoom / drag: 60 / 60 / 60 FPS, p95 klatki 16,7–16,8 ms                       |
| Wydajność, 512 elementów (dev)                                                       | 60 / 57 / 59 FPS                                                                   |
| `actionlint` 1.7.7                                                                   | 0 problemów                                                                        |
| Wizualnie (zrzuty ekranu z Playwright)                                               | siatka, elementy, Transformer, panel, nakładka edycji tekstu                       |

**Znalezione i naprawione w trakcie:**

- Pan 42 FPS przy 500 elementach. Profil CPU (CDP) pokazał koszt `jsxDEV`, a nie rysowania Konva: warstwy
  przerenderowywały się z każdą zmianą viewportu. Naprawa: memoizacja warstw, pozycja panowania poza store'em,
  kafelkowany region cullingu i przerenderowanie warstwy elementów tylko przy zmianie zbioru widocznych elementów.
- Pole tekstowe ucinało zawinięty tekst (stała wysokość) → wysokość dopasowuje się do treści.
- Podczas edycji notatki tekst skakał do góry (textarea bez wyrównania w pionie) → obliczany górny padding.
- Spacja (pan) blokowała aktywację sfokusowanych przycisków; po kliknięciu narzędzia fokus zostawał na przycisku.
- Testy E2E korzystały z hooka dostępnego tylko w dev, a CI testuje obrazy produkcyjne → asercje przez dostępną listę
  elementów; hook usunięty.
- `isContentEditable` nie działał dla elementów zagnieżdżonych (i w jsdom) → `closest('[contenteditable]')`.

**Odstępstwa / odłożone:**

- Szczegóły i ustawienia tablicy pod `/boards/$boardId/settings` (spec 21 wymienia tylko `/boards/$boardId`; spec 26
  przewiduje „Board settings” w nagłówku edytora).
- Z sekcji 23–25 odłożone: minimapa, przyciąganie do siatki i elementów oraz linie pomocnicze (`snapToGrid` gotowe w
  engine, niepodpięte), grupy i ramki, warstwy connectorów/kolaboracji, narzędzia Line/Arrow/Connector/Pen/Eraser/Image/
  Frame/Comment (skróty P, L, F, C), kopiuj/wklej (clipboard store), undo/redo (Faza 6b), pływający pasek kontekstowy.
- Treść tablicy nie jest zapisywana — znika po przeładowaniu (jawnie oznaczone w UI; Faza 5).
- Próg FPS w testach: 50 lokalnie, 30 w CI (`E2E_MIN_FPS`, wolniejsze współdzielone runnery); cel 60 FPS zweryfikowany
  lokalnie na obrazach produkcyjnych.

**Uwaga operacyjna:** do pomiarów na obrazach produkcyjnych uruchomiono stack `board-ci` na porcie 8080
(`NGINX_HTTP_PORT=8080`, `WEB_URL=http://localhost:8080`), stack dev pozostał bez zmian; po testach `board-ci` zatrzymany
(`stop`, wolumeny zachowane).

**Następny krok:** Faza 5 — persystencja canvas (agregat `CanvasElement`, `BoardOperation`, `ApplyBoardOperations`,
snapshot, autosave).

## Faza 4b – Media, rysowanie i połączenia — ukończona (2026-12-01)

Gałąź `feat/canvas-media`. Zakres dodany na prośbę użytkownika przed Fazą 5 (z Faz 7 i 9). Decyzje: upload do MinIO od
razu; „zakreślanie” = pióro + zakreślacz (+ gumka); wideo YouTube/Vimeo/Loom odtwarzane na tablicy + karty linków z
podglądem pobieranym przez API.

**Backend — moduł `assets` (ADR-013):**

- Agregat `Asset` (`PENDING` → `READY`): tylko PNG/JPEG/WebP/GIF, ≤ 10 MB, weryfikacja zapisanych bajtów (wykryty typ =
  deklarowany, ≤ 10 000 px na bok, ≤ 50 MP, SHA-256), klucz z identyfikatorów, sanityzacja nazwy pliku.
- Presigned POST (polityka: klucz, `Content-Type`, rozmiar), `complete`, presigned GET przez `/storage/` (stabilny przez
  godzinę), usuwanie, quota per workspace (`ASSET_WORKSPACE_QUOTA_MB`), sprzątanie porzuconych uploadów
  (`ASSET_CLEANUP_INTERVAL_MS`). Uprawnienia przez nowy port `BoardDirectory` (moduł Boards).
- Nginx: `/storage/` przekazuje `Host: minio:9000` (host podpisu), `nosniff` i CSP `sandbox` dla plików.
- Podglądy linków: oEmbed (wideo), Open Graph (strony), cache Redis 24 h, obraz podglądu zapisywany jako asset.
  Klient HTTP z ochroną SSRF (tylko publiczne adresy, przypięty adres połączenia, ponowna weryfikacja przekierowań,
  limity czasu/rozmiaru/dekompresji).
- Migracja `20261201181017_assets`; nowe zmienne w `env.ts`, Compose (prod wymaga `S3_PUBLIC_ENDPOINT` i kluczy S3),
  `.env.example`, `turbo.json`. Zależności (przypięte): `@aws-sdk/client-s3`, `s3-presigned-post`, `s3-request-presigner`
  3.1183.0, `image-size` 2.3.0.

**Kontrakty i engine:** elementy `IMAGE`, `LINK` (z `embed: { provider, videoId }` — URL iframe zawsze wyliczany),
`FREEHAND` (≤ 5 000 punktów), `CONNECTOR` (końce przypięte lub wolne, proste, groty); `parseVideoEmbed`,
`normalizeUserUrl`, schematy assetów i podglądów; `canvas-engine`: upraszczanie RDP, odległość od łamanej, skalowanie
punktów, punkty zaczepienia na bokach obróconych elementów, automatyczny wybór boków połączenia.

**Frontend:**

- Obrazy: przycisk „Image”, wklejanie (Ctrl/⌘ + V), przeciągnij-i-upuść; status uploadu i błędy; tekst alternatywny;
  resize z zachowaniem proporcji. Obrazy ładowane z tego samego origin (canvas nie jest „skażony”).
- Linki: wklejenie adresu lub okno „Link or video”; karta od razu, podgląd dociągany; wideo odtwarzane w miejscu
  (iframe z allowlisty, `sandbox`, YouTube przez `youtube-nocookie.com`), podwójne kliknięcie lub „Play video”; Escape
  zamyka.
- Pióro (P), zakreślacz (M, tryb `multiply`), gumka (E, usuwa całe pociągnięcia).
- Połączenia (L): przeciągnięcie od elementu do elementu (lub w puste miejsce), podgląd z podświetleniem celu; końce
  podążają za elementami także w trakcie przeciągania; uchwyty końców do przepinania; styl linii, grubość, groty;
  usunięcie elementu usuwa jego połączenia (polityka kaskadowa); duplikacja przemapowuje połączenia na kopie.

**Weryfikacja (uruchomione):**

| Sprawdzenie                                                           | Wynik                                                                                                               |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`, `lint` (12), `typecheck` (11), `build` (6)       | OK                                                                                                                  |
| `pnpm test --force`                                                   | OK — API 150, web 63, canvas-engine 69, contracts 40, api-client 12, ui 5, utils 6                                  |
| `pnpm test:integration` (Testcontainers z MinIO)                      | OK — 49 (assets 8: upload, presigned GET, uprawnienia, podmiana treści, polityka, quota, sprzątanie, podgląd linku) |
| Playwright smoke (build produkcyjny web)                              | OK — 5                                                                                                              |
| Playwright full-stack, dev (dwa przebiegi)                            | OK — 24/24 (w tym 5 nowych: obrazy, odrzucenie, linki/wideo, pióro/gumka, połączenia)                               |
| Playwright full-stack, obrazy produkcyjne (`board-ci`, port 8080), ×2 | OK — 24/24                                                                                                          |
| Wydajność, 512 elementów (prod / dev)                                 | 60/60/60 FPS / 60/58/59 FPS (pan/zoom/drag)                                                                         |
| Wizualnie (zrzuty z Playwright)                                       | obraz, karta wideo z miniaturą i odtwarzanie, karta linku z podglądem, pióro, zakreślacz, połączenia                |

**Znalezione i naprawione w trakcie:**

- Test polityki uploadu zakładał, że liczy się typ części z plikiem; S3 POST bierze `Content-Type` z pola formularza —
  test sprawdza teraz podmianę tego pola (403).
- Przycisk zamknięcia wideo zasłaniał ikonę ustawień YouTube → poza ramką; panel właściwości wychodził poza szerokość
  przy długim URL → `min-w-0`.
- Jest bez `--experimental-vm-modules` nie ładuje ESM z `@board/contracts` — testy uruchamiane skryptami pakietu.

**Odstępstwa / uwagi:**

- Zakres przeniesiony z Faz 7 i 9 (zapisane w planie jako Faza 4b).
- Skróty spoza tabeli spec 25: M (zakreślacz), E (gumka); L otwiera konektor (brak osobnego narzędzia linii).
- Dopóki treść tablicy nie jest zapisywana (Faza 5), assety zostają w MinIO, a elementy nie — sprzątanie nieużywanych
  assetów razem z persystencją.
- Walidacja treści czyta nagłówki obrazu (typ, wymiary), bez pełnego dekodowania.
- Podglądy linków wymagają dostępu API do internetu; bez niego karty mają tylko adres (testy E2E są na to odporne).
- Nginx i API muszą zgadzać się co do wewnętrznego hosta MinIO (`minio:9000`).

**Uwaga operacyjna:** `board-ci` uruchomiony na porcie 8080 do testów na obrazach produkcyjnych i ponownie zatrzymany.

## Faza 5 – Persystencja canvas — ukończona (2026-12-02)

Gałąź `feat/canvas-persistence` (od `feat/canvas-media` po commicie Fazy 4b).

**Backend — moduł `canvas` (ADR-009, ADR-010):**

- Agregat `CanvasElement` (jeden na element): tworzenie, zmiany (przesunięcie, rozmiar, obrót, kolejność, właściwości,
  blokada), usuwanie miękkie, usuwanie kaskadowe połączeń, przywracanie. Każda zmiana sprawdza `expectedVersion` i
  zwiększa `version`; usunięte elementy nie mogą być zmieniane; zablokowany element przyjmuje tylko odblokowanie.
  Walidacja właściwości i minimalnych rozmiarów per typ przez port `ElementTypeRules` (implementacja na schematach Zod z
  `@board/contracts` — domena bez zależności od frameworków).
- `ApplyBoardOperationsHandler`: transakcja → `INSERT … ON CONFLICT` + `SELECT … FOR UPDATE` na `board_canvas_states` →
  idempotencja `(board_id, operation_id)` (po blokadzie, więc równoległe duplikaty stosowane raz) → operacje w kolejności →
  połączenia muszą wskazywać żywe elementy tej samej tablicy → zapis elementów, `revision + 1`, wpis w dzienniku.
  Konflikt: `409 VERSION_CONFLICT` z `conflicts` (stan autorytatywny), nic nie jest zapisywane.
- Zapytania: snapshot (`REPEATABLE READ`), operacje od rewizji (stronicowane, `hasMore`).
- REST: `GET /boards/:id/canvas`, `GET` / `POST /boards/:id/operations`; `ZodValidationPipe` dla unii z kontraktów;
  limit JSON 2 MB; `DomainException.extensions` → dodatkowe pola w `ErrorResponse`.
- Prisma: `canvas.prisma` (`BoardCanvasState` przeniesiony z Boards, `CanvasElement`, `BoardOperation`), migracja
  `20261202093100_canvas` z ograniczeniami CHECK. Boards nie tworzy już stanu canvas (tworzony leniwie).

**Kontrakty i klient API:** `canvas/operations.ts` (unia operacji, batch ≤ 200, wynik, snapshot, zmiany, konflikt),
`ELEMENT_PROPERTIES_SCHEMAS`; `createCanvasApi`, `canvasConflictsOf`, `ApiError.body`.

**Frontend:**

- Edytor startuje ze snapshotu (zapytanie bez odświeżania w tle; błąd ładowania z „Try again”).
- Store canvas zgłasza zmienione id (`setCanvasChangeListener`); geometria połączeń wyliczana z elementów nie jest
  wysyłana. `CanvasSync`: diff stanu potwierdzonego i lokalnego → najwęższe operacje (połączenia na końcu,
  odblokowanie osobno), autosave po 500 ms ciszy (co najmniej co 2 s), jeden batch naraz (≤ 100 operacji, ≤ 1 MB),
  ponawianie z backoffem i tym samym `operationId`, rekonsyliacja konfliktów, cofnięcie odrzuconych zmian, wysyłka
  pozostałych zmian przy wyjściu z edytora, potwierdzenie zamknięcia karty z niezapisanymi zmianami.
- Nagłówek: wskaźnik zapisu („All changes saved” / „Saving…” / „Offline — …” / błąd) zamiast „Local draft”.

**Weryfikacja (uruchomione):**

| Sprawdzenie                                                           | Wynik                                                                                     |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `pnpm format:check`, `lint` (12), `typecheck` (11), `build` (6)       | OK                                                                                        |
| `pnpm test --force`                                                   | OK — API 172, web 80, canvas-engine 69, contracts 45, api-client 13, ui 5, utils 6        |
| `pnpm test:integration`                                               | OK — 57 (canvas 8: snapshot, idempotencja równoległa, 8 równoległych batchy, konflikt, …) |
| Playwright smoke (build produkcyjny web)                              | OK — 5                                                                                    |
| Playwright full-stack, dev (dwa przebiegi)                            | OK — 27/27 (nowe: zapis i odtworzenie, konflikt między kartami, offline + ponowienie)     |
| Playwright full-stack, obrazy produkcyjne (`board-ci`, port 8080), ×2 | OK — 27/27                                                                                |
| Wydajność, 512 elementów (prod / dev)                                 | 60/60/60 FPS / 60/57/59 FPS (pan/zoom/drag); 512 elementów zapisanych w kilku batchach    |

**Znalezione i naprawione w trakcie:**

- `syncConnectors` mutował obiekty snapshotu zamrożone przez Immer (StrictMode uruchamia efekt dwa razy) → błąd po
  przeładowaniu tablicy z połączeniem; teraz elementy są podmieniane, test regresji w `canvas-store.test.ts`.
- Nowy wskaźnik zapisu ma `role="status"` — test mediów zawężony do listy „Uploads”.
- Pierwszy przebieg na `board-ci` bez `S3_PUBLIC_ENDPOINT=http://localhost:8080/storage` (błąd konfiguracji
  uruchomienia, nie kodu) — upload szedł do stacku dev; po poprawce 27/27.

**Odstępstwa / odłożone:**

- Kopiowanie treści przy duplikowaniu tablicy → Faza 9 (obrazy wskazują assety tablicy źródłowej). Test duplikowania
  sprawdza pustą kopię przez `GET /canvas`.
- `GROUP_ELEMENTS` / `UNGROUP_ELEMENTS` i `parentId ≠ null` odrzucane do Fazy 7; `GET /boards/:id/elements[/:id]` niezaimplementowane.
- Zdarzenia domenowe dla rozgłaszania (spec 10.12) — Faza 6. `BoardOperation` tymczasowo w module Canvas (History: Faza 10).
- Brak realtime: druga karta widzi zmiany dopiero po przeładowaniu; jednoczesna edycja tego samego elementu kończy się
  konfliktem i podmianą (użytkownik jest informowany).

**Uwaga operacyjna:** stack dev przebudowany z `--renew-anon-volumes` (migracja zastosowana); `board-ci` (port 8080)
uruchomiony do testów na obrazach produkcyjnych i ponownie zatrzymany (`stop`, wolumeny zachowane).

**Następny krok:** Faza 6 — współpraca w czasie rzeczywistym (Socket.IO, ten sam handler operacji, broadcast po commicie).

## Faza 6 – Współpraca w czasie rzeczywistym — ukończona (2026-12-02)

Gałąź `feat/realtime-collaboration` (od `main` po Fazie 5).

**Backend — moduł `collaboration` (ADR-007, ADR-008, ADR-012):**

- `BoardGateway` (Socket.IO, `/socket.io`): uwierzytelnianie handshake'u cookie sesji przez nowy port
  `SessionAuthenticator` (Identity), walidacja Origin i limit 2 MB w `RealtimeIoAdapter`, walidacja Zod, token buckets
  per połączenie, odpowiedzi przez ack `RealtimeAck` z kontraktem błędów REST (`toErrorResponse` wydzielone z filtra).
  Każde żądanie sprawdza, czy sesja jest aktywna; zakończona sesja → `UNAUTHENTICATED` i rozłączenie.
- Zdarzenia: `board:join` / `board:leave`, `board:operation:submit` (ta sama komenda co REST), `board:sync:request`
  (replay z dziennika), `cursor:move` (volatile), `selection:update`, `presence:update`; serwer: `board:operation:committed`
  (do całego pokoju, także dla zapisów REST, po commicie), presence, kursory, selekcje, `board:access:changed` /
  `board:access:revoked`.
- Canvas publikuje `CanvasOperationsAppliedEvent` po commicie (nie dla duplikatów i odrzuconych batchy); nowe zapytanie
  `GetCanvasRevisionQuery`.
- Presence w Redis (`presence:board:{boardId}:{connectionId}`, TTL 60 s, heartbeat 20 s, czyszczenie przy starcie).
- Odebranie dostępu w trakcie sesji: handlery outboxa dla zmian widoczności / archiwizacji / usunięcia tablicy i zmian
  członkostwa w workspace ponownie sprawdzają otwarte połączenia.
- `HttpThrottlerGuard` (throttler REST pomija WebSocket); filtr wyjątków ignoruje konteksty inne niż HTTP.
- Zależności (przypięte, peer deps sprawdzone): `@nestjs/websockets`, `@nestjs/platform-socket.io` 12.6.3,
  `socket.io` / `socket.io-client` 4.8.4.

**Frontend — `features/collaboration`:**

- `connectBoardSession`: socket z cookie, dołączenie do pokoju, batche przez socket (REST bez połączenia), timeout ack →
  ponowienie z tym samym `operationId`, `RevisionStream` (kolejność, duplikaty, bufor, luki → `board:sync:request`,
  porażka → snapshot), ponowne dołączenie po reconnect, odświeżenie sesji i ponowne połączenie po `UNAUTHENTICATED`.
- `CanvasSync.applyRemote`: zmiany innych użytkowników trafiają do edytora; dla elementów z niezapisanymi zmianami stan
  zdalny czeka („stash”), a lokalny batch wciąż niesie edytowaną wersję → serwer zgłasza konflikt zamiast cichego
  nadpisania. `resetFromSnapshot` dla fallbacku.
- UI: awatary obecnych użytkowników i stan połączenia w nagłówku, kursory i selekcje innych na warstwie Konva,
  komunikat o odebranym dostępie.

**Weryfikacja (uruchomione):**

| Sprawdzenie                                                           | Wynik                                                                                                                                                   |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`, `lint` (12), `typecheck` (11), `build` (6)       | OK                                                                                                                                                      |
| `pnpm test --force`                                                   | OK — API 176, web 87, canvas-engine 69, contracts 48, api-client 13, ui 5, utils 6                                                                      |
| `pnpm test:integration`                                               | OK — 63 (collaboration 6: handshake + Origin, pokoje, broadcast WS/REST, konflikt, duplikaty, replay, kursory/selekcje, odebranie dostępu, wylogowanie) |
| Playwright smoke                                                      | OK — 5                                                                                                                                                  |
| Playwright full-stack, dev (dwa przebiegi)                            | OK — 29/29 (nowe: scenariusz 11 kroków ze spec 32, odebranie dostępu; persystencja przez WS)                                                            |
| Playwright full-stack, obrazy produkcyjne (`board-ci`, port 8080), ×2 | OK — 29/29                                                                                                                                              |
| Wydajność, 512 elementów (prod / dev)                                 | 60/60/60 / 60/57/59 FPS                                                                                                                                 |
| Restart API w trakcie edycji (jednorazowy test na `board-ci`)         | OK — połączenie wraca, zmiana z czasu restartu zapisana, po przeładowaniu oba elementy                                                                  |

**Znalezione i naprawione w trakcie:**

- Testy Fazy 5 zakładały transport REST (oczekiwanie na `POST /operations`, blokada trasy REST, konflikt między kartami
  bez realtime) → przepisane; wspólny helper `controllableNetwork` (offline + przechwytywanie WebSocketów).
- Zamknięcie nieskojarzonego WebSocketa przez `routeWebSocket` zawieszało klienta do 20 s → w teście połączenia podczas
  „offline” są wstrzymywane i zestawiane po powrocie sieci; klient ma `reconnectionDelayMax` 3 s.
- Globalny filtr wyjątków i throttler zakładały kontekst HTTP.

**Odstępstwa / odłożone:**

- `element:preview` (podgląd przeciągania na żywo) — nie zaimplementowane; przeciągnięcie jest commitowane na końcu.
- `presence:updated` zarezerwowane w kontraktach, nieużywane.
- Jedna instancja API (spec 27): pokoje i limity w pamięci; skalowanie wymaga adaptera Redis (ADR-008, ADR-012).
- Scenariusz „restart serwera” zweryfikowany jednorazowo, nie jest w stałym zestawie E2E (wymaga dostępu do Dockera).
  „Undo po zmianie zdalnej” — Faza 6b.

**Uwaga operacyjna:** stack dev przebudowany z `--renew-anon-volumes` (nowe zależności); `board-ci` (port 8080,
`S3_PUBLIC_ENDPOINT=http://localhost:8080/storage`) uruchomiony do testów i zatrzymany (`stop`).

**Następny krok:** Faza 6b — undo/redo, eksport PNG, przegląd checklisty MVP (sekcja 36).

## Faza 6b – Domknięcie MVP — ukończona (2026-12-02)

Gałąź `feat/mvp-completion`.

**Undo / redo (spec 15, 25):**

- `UndoHistory` (`features/canvas/history`): stos per edytor ze stanami elementów przed/po każdej lokalnej zmianie
  (limit 100; szybkie kolejne edycje tych samych istniejących elementów w ciągu 1 s to jeden krok, utworzenia i
  usunięcia zawsze osobno). Undo/redo stosuje stany jako nową lokalną zmianę (`restoreStates` w store) — `CanvasSync`
  wysyła ją jako zwykłe operacje z oczekiwanymi wersjami; usunięte elementy wracają przez `RESTORE_ELEMENT`
  (tombstones w `CanvasSync`), dalsze różnice w kolejnym batchu.
- Bezpieczeństwo: krok jest odrzucany („Can't undo: someone else changed these elements…”), jeśli bieżący stan elementu
  różni się od zapamiętanego (zmiana innego użytkownika); zmiany, których klient jeszcze nie zna, odrzuca serwer
  (konflikt wersji). Zmiany innych użytkowników nigdy nie trafiają na stos.
- Skróty Ctrl/⌘ + Z, Ctrl/⌘ + Shift + Z, Ctrl + Y; przyciski Undo/Redo w pasku narzędzi.
- Store canvas: wielu subskrybentów zmian (`subscribeCanvasChanges`, ze stanami sprzed zmiany).

**Eksport PNG (spec 18):** przycisk „Export” w nagłówku (także dla widzów) → cała tablica lub zaznaczenie,
rozdzielczość 1×/2×/3×, przezroczyste tło; render poza ekranem tymi samymi komponentami co edytor (wszystkie elementy,
nie tylko widoczne), obrazy ładowane przed renderem, limit 8192 px na bok (z informacją o zmniejszeniu).

**Przegląd checklisty MVP (sekcja 36):**

| Pozycja                                             | Stan | Gdzie / test                                                 |
| --------------------------------------------------- | ---- | ------------------------------------------------------------ |
| Rejestracja i uwierzytelnianie                      | ✔    | Faza 2; `auth.spec.ts`, `auth.int-spec.ts`                   |
| Zarządzanie workspace'ami                           | ✔    | Faza 3; `workspaces-boards.spec.ts`                          |
| Zarządzanie tablicami                               | ✔    | Faza 3                                                       |
| Podstawowe uprawnienia tablic                       | ✔ *  | `BoardAccessPolicy` (REST + WS); * patrz uwaga               |
| Nieskończony canvas, pan i zoom                     | ✔    | Faza 4; `canvas.spec.ts`                                     |
| Karteczki, tekst, kształty                          | ✔    | Faza 4                                                       |
| Przeciąganie, zmiana rozmiaru, usuwanie             | ✔    | Faza 4                                                       |
| Persystencja elementów                              | ✔    | Faza 5; `canvas-persistence.spec.ts`, `canvas.int-spec.ts`   |
| Współpraca w czasie rzeczywistym, kursory, obecność | ✔    | Faza 6; `collaboration.spec.ts`, `collaboration.int-spec.ts` |
| Idempotencja operacji, wykrywanie konfliktów        | ✔    | Fazy 5–6; testy integracyjne i scenariusz 11 kroków          |
| Ponowne łączenie                                    | ✔    | Faza 6                                                       |
| Podstawowe undo/redo                                | ✔    | Faza 6b; `undo-export.spec.ts`, `undo-history.test.ts`       |
| Eksport PNG                                         | ✔    | Faza 6b; `undo-export.spec.ts` (sygnatura i wymiary pliku)   |
| Środowisko deweloperskie w Dockerze                 | ✔    | Faza 1; Compose dev + obrazy produkcyjne w CI                |

\* **Uwaga (uprawnienia):** tablice widoczne dla workspace'u edytują właściciel tablicy oraz właściciele/admini
workspace'u; zwykli członkowie mają podgląd, goście nic. Nadawanie roli EDITOR/COMMENTER na pojedynczej tablicy
(`BoardPermission`, spec 12) jest w Fazie 8 — do tego czasu współpraca nad cudzą tablicą wymaga roli admina.

**Definition of Done (sekcja 39):** reguły domenowe, autoryzacja, walidacja wejścia i obsługa błędów zaimplementowane
dla wszystkich funkcji MVP; testy jednostkowe i integracyjne obecne; API (`API.md`, `WEBSOCKET_PROTOCOL.md`, Swagger)
i dokumentacja zaktualizowane; migracje w repozytorium; TypeScript i ESLint przechodzą; Docker działa (dev i obrazy
produkcyjne). Wyszukiwanie TODO/FIXME/„not implemented” w kodzie źródłowym: brak (poprawiony jeden nieaktualny
komentarz w `canvas-sync.ts`).

**Weryfikacja (uruchomione):**

| Sprawdzenie                                                           | Wynik                                                                              |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `pnpm format:check`, `lint` (12), `typecheck` (11), `build` (6)       | OK                                                                                 |
| `pnpm test --force`                                                   | OK — API 176, web 97, canvas-engine 69, contracts 48, api-client 13, ui 5, utils 6 |
| `pnpm test:integration`                                               | OK — 63                                                                            |
| Playwright smoke                                                      | OK — 5                                                                             |
| Playwright full-stack, dev (dwa przebiegi)                            | OK — 32/32 (nowe: undo/redo z przywróceniem, odmowa undo, eksport PNG)             |
| Playwright full-stack, obrazy produkcyjne (`board-ci`, port 8080), ×2 | OK — 32/32, 60/60/60 FPS przy 512 elementach                                       |

**Znalezione i naprawione w trakcie:** scalanie kroków historii łączyło utworzenie elementu z jego szybkim
przesunięciem (undo usuwało element) → scalane są tylko edycje istniejących elementów.

**Odstępstwa / odłożone:** eksport JSON (spec 18) — Faza 10; eksport wybranej ramki — z ramkami (Faza 7); historia
undo nie przetrwa przeładowania strony (stos lokalny, zgodnie ze spec 15).

**Następny krok:** decyzja — Faza 7 (zaawansowany edytor) albo wcześniej uprawnienia tablic z Fazy 8.

## Faza 8 (część) – Role tablicowe — ukończona (2026-12-02)

Gałąź `feat/board-permissions`. Wyciągnięte z Fazy 8 przed Fazę 7 na prośbę użytkownika (usuwa uwagę z checklisty MVP:
współpraca nad cudzą tablicą nie wymaga już roli admina workspace'u).

**Backend (moduł Boards, spec 12):**

- Agregat `Board` przechowuje jawne uprawnienia (`BoardPermissionEntry`: EDITOR / COMMENTER / VIEWER); `grantPermission`
  (także zmiana roli, idempotentne), `revokePermission`; zdarzenia `boards.board-permission-granted|changed|revoked`
  przez outbox. Właściciela nie można zmienić; roli OWNER nie można nadać; zarchiwizowanej tablicy nie można dalej
  udostępniać, ale dostęp można odebrać. Zmiany uprawnień nie zmieniają `version` metadanych.
- `BoardAccessPolicy`: rola efektywna = silniejsza z roli z workspace'u i roli jawnej (także na tablicach prywatnych i
  dla gości), nigdy bez członkostwa w workspace. Ta sama polityka dla REST i WebSocket (`BoardDirectory`).
- Read model: listy tablic obejmują tablice udostępnione użytkownikowi; `explicitRole` w rekordzie.
- Komendy `GrantBoardPermission` (POST/PATCH), `RevokeBoardPermission`, zapytanie `GetBoardPermissions`; cel musi być
  członkiem lub gościem workspace'u (`TARGET_NOT_WORKSPACE_MEMBER`).
- Collaboration: zdarzenia uprawnień wywołują ponowne sprawdzenie otwartych połączeń tablicy (`board:access:changed` /
  `board:access:revoked`).
- Migracja `20261202104145_board_permissions` (tabela `board_permissions`, enum `board_role`).

**Frontend:** sekcja „Sharing” w ustawieniach tablicy — lista osób z dostępem (właściciel + role jawne), dla
zarządzających: dodawanie członka workspace'u z rolą, zmiana roli, usunięcie. Otwarty edytor użytkownika reaguje na
zmianę roli na żywo (odświeżenie uprawnień tablicy).

**Weryfikacja (uruchomione):**

| Sprawdzenie                                                           | Wynik                                                                              |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `pnpm format:check`, `lint` (12), `typecheck` (11), `build` (6)       | OK                                                                                 |
| `pnpm test --force`                                                   | OK — API 180, web 97, canvas-engine 69, contracts 48, api-client 13, ui 5, utils 6 |
| `pnpm test:integration`                                               | OK — 67 (nowe: board-permissions 3, collaboration +1: awans/odebranie w sesji WS)  |
| Playwright smoke                                                      | OK — 5                                                                             |
| Playwright full-stack, dev (dwa przebiegi)                            | OK — 33/33 (nowy: nadanie roli Editor w UI, edycja, degradacja na żywo)            |
| Playwright full-stack, obrazy produkcyjne (`board-ci`, port 8080), ×2 | OK — 33/33, 60/60/60 FPS                                                           |

**Uwaga operacyjna:** po nowej migracji stack dev wymagał `up --build --renew-anon-volumes` (klient Prisma w
anonimowym wolumenie); pierwszy przebieg E2E przed przebudową nie przeszedł z tego powodu. `board-ci` zatrzymany.

**Odłożone (reszta Fazy 8):** zaproszenia do tablic e-mailem, share linki, komentarze, wzmianki, powiadomienia.
Uprawnienia jawne zostają po usunięciu z workspace'u, ale nie dają dostępu (polityka wymaga członkostwa).

**Następny krok:** Faza 7 — zaawansowany edytor.

## Faza 7 – Zaawansowany edytor — ukończona (2026-12-02)

Gałąź `feat/advanced-editor`. Decyzja architektoniczna: ADR-017 (grupy i ramki jako relacje `parentId`).

**Kontrakty i backend (moduł Canvas):**

- Nowe typy elementów `FRAME` (tytuł ≤ 200 znaków, tło) i `GROUP` (bez właściwości); `ElementChanges.parentId`;
  `ConnectorProperties.routing`: `straight` | `orthogonal` | `curved`.
- Funkcja domenowa `hierarchyViolation` (bez frameworka): rodzic to żywy `GROUP`/`FRAME` tej samej tablicy, ramki nie są
  zagnieżdżane, brak cykli, głębokość ≤ 16. Sprawdzana dla stanu końcowego batcha (kolejność operacji bez znaczenia);
  brakujący/usunięty rodzic → konflikt wersji, błędna struktura → `INVALID_PARENT` (422). Usunięty wyjątek
  `GROUPING_NOT_SUPPORTED`.
- Kaskada w `ApplyBoardOperationsHandler`: usunięcie kontenera usuwa członków (rekurencyjnie, także zablokowanych) i
  konektory przypięte do usuniętych elementów — chyba że batch przenosi ich gdzie indziej (rozgrupowanie). Zablokowany
  element można usunąć tylko kaskadą. Nowa metoda repozytorium `findLiveChildren`.
- Bez migracji: kolumna `parent_id` i indeks istniały od Fazy 5.

**Frontend:**

- Model hierarchii (`model/hierarchy.ts`): członkowie, przodkowie, efektywna blokada (blokada grupy blokuje członków),
  cel kliknięcia (cała grupa; dwuklik — poziom głębiej), członkostwo w ramkach (środek elementu w ramce), kolejność
  renderowania (ramki pod wszystkim).
- Store: geometria grup wyliczana z członków (jak konektory — nie jest raportowana jako zmiana), kaskada przy usuwaniu,
  `parentId` w łatkach. Grupowanie/rozgrupowanie/utworzenie ramki to jedna zmiana (`restoreStates`) → jeden krok undo i
  jeden atomowy batch.
- Sync: przy dzieleniu na batche kontenery tworzone idą pierwsze, usuwane ostatnie; usunięcia wynikające z kaskady nie
  są wysyłane (serwer je zwraca); elementy usunięte kaskadą serwera (np. dodane przez kogoś innego) znikają lokalnie.
- Komendy: `groupSelection` / `ungroupSelection`, `alignSelection` / `distributeSelection` (`@board/canvas-engine`
  `alignRects`, `distributeRects`), `translateEach` (przesunięcie z członkami + członkostwo w ramkach), `addFrame`,
  `cloneElements` (duplikowanie i wklejanie z przemapowaniem id, rodziców i końców konektorów).
- Schowek: zdarzenia `copy` / `cut` / `paste` (JSON z markerem `board-elements`, walidowany Zod); wklejanie w miejscu
  kursora, bez kursora obok oryginałów; działa między tablicami (referencje do nieskopiowanych elementów odpinane).
- Snapping przy przeciąganiu (`snapToElements`, `snapRectToGrid` w canvas-engine): krawędzie i środki widocznych
  elementów w promieniu 6 px ekranu, różowe linie pomocnicze; przełącznik „Snap to grid” (siatka 24, zapamiętywany);
  Alt wyłącza.
- Ramki: narzędzie **F**, tytuł nad ramką o stałym rozmiarze na ekranie (osobny węzeł, nie wpływa na transformer),
  edycja dwuklikiem lub w panelu, brak obrotu; zmiana rozmiaru aktualizuje członkostwo. Eksport PNG: opcja „Frame …”
  (obszar ramki, przycięty).
- Konektory łamane i krzywe (`connectorRoute`: kierunki wyjścia z boków elementów, uproszczone łamanie; krzywa Béziera);
  wybór „Straight / Elbow / Curved” w panelu.
- UI: sekcja „Group and align” w panelu, pływający pasek nad zaznaczeniem (kolory, duplikuj, grupuj, blokuj, usuń;
  ukryty podczas gestów), minimapa (Canvas 2D, klik/przeciągnięcie przenosi widok; domyślnie zwinięta, zapamiętywana),
  okno skrótów (`?` i przycisk w nagłówku). Panel właściwości przewija się zamiast wchodzić pod kontrolki widoku.

**Weryfikacja (uruchomione):**

| Sprawdzenie                                                                      | Wynik                                                                               |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `pnpm format:check`, `lint` (12), `typecheck` (11), `build` (6)                  | OK                                                                                  |
| `pnpm test --force`                                                              | OK — API 188, web 112, canvas-engine 80, contracts 51, api-client 13, ui 5, utils 6 |
| `pnpm test:integration`                                                          | OK — 68 (nowy: grupy/ramki, kaskada, `INVALID_PARENT`)                              |
| Playwright smoke                                                                 | OK — 5                                                                              |
| Playwright full-stack, dev (dwa przebiegi)                                       | OK — 35/35 (nowe: `advanced-editor.spec.ts` ×2)                                     |
| Playwright full-stack, obrazy produkcyjne (`board-ci`, port 8080), dwa przebiegi | OK — 35/35                                                                          |

**Znalezione i naprawione w trakcie:** minimapa zasłaniała dół panelu właściwości, a pływający pasek — uchwyt obrotu
transformera (3 testy E2E z Faz 4–5) → pasek 66 px nad zaznaczeniem, minimapa domyślnie zwinięta, panel przewijany.

**Uwaga operacyjna:** stack dev przebudowany z `--renew-anon-volumes`. Pierwszy przebieg na `board-ci` trafił w limit
rejestracji (`AUTH_RATE_LIMIT_PER_MINUTE=10`, 429 — konfiguracja uruchomienia, nie kod); kolejne przebiegi z
`AUTH_RATE_LIMIT_PER_MINUTE=1000`. `board-ci` zatrzymany (`stop`).

**Odstępstwa / odłożone:**

- Grupowanie jako zwykły batch (CREATE + UPDATE `parentId`) zamiast osobnych typów operacji `GROUP_ELEMENTS` /
  `UNGROUP_ELEMENTS` (zostają zarezerwowane) — ADR-017.
- Grupy tylko się przesuwają (bez skalowania i obrotu — spec 23 dopuszcza później); ramki nie przycinają zawartości;
  snapping tylko przy przesuwaniu (nie przy zmianie rozmiaru).
- Zaznaczanie prostokątem trzeba zacząć poza ramką (przeciągnięcie wnętrza ramki ją przesuwa).
- „Add comment” w pływającym pasku i narzędzie **C** — z komentarzami (Faza 8). Osobne narzędzia Line/Arrow nie
  powstały: linie i strzałki to konektory (L), bez lub z grotami.
- Obrazy wklejone na tablicę z innego workspace'u pokazują placeholder dla osób bez dostępu do assetu.

**Następny krok:** reszta Fazy 8 — zaproszenia do tablic, share linki, komentarze, wzmianki, powiadomienia.

## Faza 8.1 – Zaproszenia do tablic i share linki — ukończona (2026-12-02)

Gałąź `feat/board-invitations-share-links`. Fazę 8 podzielono na kroki: **8.1** zaproszenia + share linki, **8.2**
powiadomienia, **8.3** komentarze i wzmianki.

**Backend (moduł Boards, spec 12, ADR-018):**

- Agregaty `BoardInvitation` (e-mail + rola, 7 dni, akceptuje tylko adresat, raz) i `ShareLink` (rola, opcjonalne
  wygaśnięcie 1–365 dni, odwołanie); tokeny 32 B, w bazie tylko SHA-256, zwracane raz. Zdarzenia
  `boards.board-invitation-created|accepted`, `boards.share-link-created|revoked` przez outbox (`BoardUnitOfWork.commitAll`).
- Nowy port `WorkspaceEnrollment` (moduł Workspaces): akceptacja zaproszenia / użycie linku dodaje osobę spoza
  workspace'u jako `GUEST` i nadaje rolę jawną (`Board.grantAtLeast` — nigdy nie obniża roli, nie dotyka właściciela)
  w jednej transakcji (`BoardJoiner`). `BoardAccessPolicy` bez zmian (dostęp nadal wymaga członkostwa).
- Widoczność `SHARED_LINK` odblokowana: = widoczność workspace'u + możliwość użycia linków; linki działają tylko przy
  niej (`LINK_SHARING_DISABLED`). Nieznane, wygasłe i odwołane tokeny → `404`.
- Komendy/zapytania: `CreateBoardInvitation`, `RevokeBoardInvitation`, `GetBoardInvitations`, `AcceptBoardInvitation`
  (po tokenie lub po id — dla powiadomień), `CreateShareLink`, `RevokeShareLink`, `GetBoardShareLinks`,
  `GetShareLinkPreview`, `JoinBoardViaShareLink`; 10 endpointów (`docs/API.md`).
- Migracja `20261202114743_board_invitations_share_links` (tabele `board_invitations`, `share_links`).
- Sprzątanie: zdublowane providery w `BoardsModule`.

**Kontrakty / klient / UI:** schematy zaproszeń i linków w `@board/contracts`, metody w `boardsApi`. Sekcja „Sharing”
w ustawieniach tablicy: „Invite by email” (link do skopiowania, lista oczekujących z odwołaniem) i „Share links”
(„Turn on link sharing”, rola, wygaśnięcie, lista aktywnych z odwołaniem). Strony `/board-invitations/$token` i
`/share/$token` (podgląd: nazwa tablicy, rola, wygaśnięcie, obecna rola). Wybór widoczności: „Workspace and anyone
with a link”; ikona linku na karcie tablicy.

**Weryfikacja (uruchomione):**

| Sprawdzenie                                                     | Wynik                                                                               |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `pnpm format:check`, `lint` (12), `typecheck` (11), `build` (6) | OK                                                                                  |
| `pnpm test --force`                                             | OK — API 197, web 112, canvas-engine 80, contracts 52, api-client 13, ui 5, utils 6 |
| `pnpm test:integration`                                         | OK — 72 (nowy `board-sharing` ×4)                                                   |
| Playwright smoke                                                | OK — 5                                                                              |
| Playwright full-stack, dev                                      | OK — 37/37 (nowe: zaproszenie gościa, share link z odwołaniem)                      |

**Uwaga operacyjna:** stack dev przebudowany z `--renew-anon-volumes` (nowa migracja). Obrazy produkcyjne (`board-ci`)
nie były uruchamiane w tym kroku.

**Odstępstwa / odłożone:**

- Share linki dają trwałe uprawnienie jawne (odwołanie linku blokuje nowe dołączenia, nie odbiera dostępu) — ADR-018.
- Zaproszenia bez e-maili: link pokazywany raz zapraszającemu; powiadomienie w aplikacji — krok 8.2.
- Moduł „Sharing” ze spec 6 nie jest wydzielony — zaproszenia i linki w module Boards (ADR-018).

**Następny krok:** 8.2 — powiadomienia (moduł Notifications, outbox → PostgreSQL + WebSocket `user:{id}`).

## Faza 8.2 – Powiadomienia — w toku (2026-12-02)

Zrobione (fundament, bez modułu Notifications i bez UI):

- `TransactionManager.afterCommit` (wywołania po commicie najbardziej zewnętrznej transakcji, nigdy po rollbacku).
- Porty: `UserChannel` (Collaboration, pokój `user:{id}`), `BoardDirectory.describe`, `WorkspaceDirectory.describe`,
  `BoardAccessSummary.canComment`; zdarzenia uprawnień tablic mają `source` (`DIRECT` / `INVITATION` / `SHARE_LINK`).
- Kontrakty `notifications` (typy ze spec 17, lista z kursorem, licznik, zdarzenia `notification:created`,
  `notifications:changed`); schemat Prisma i migracja `20261202120429_notifications` (tabela jeszcze nieużywana).

Weryfikacja: format, lint, typecheck, `pnpm test` (API 197), build — OK; `pnpm test:integration` — 72/72 w 2 z 3
przebiegów, w pierwszym 1 test nie przeszedł (niestabilny, nie zidentyfikowany — do zbadania).

Pozostało: moduł Notifications (domena, komendy/zapytania, handlery outboxa, REST), akceptacja zaproszenia do
workspace'u po id, dzwonek w UI, testy, dokumentacja.

## Faza 8b.1 – Konektory diagramowe: etykiety i groty notacji — ukończona (2026-12-02)

Projekt: `docs/superpowers/specs/2026-12-02-diagram-connectors-design.md`, plan:
`docs/superpowers/plans/2026-12-02-diagram-connectors.md`.

Zrobione:

- Kontrakty: `startLabel` / `middleLabel` / `endLabel` (opcjonalne, maks. 200 znaków), `ArrowheadSchema` rozszerzony o
  `open-arrow`, `circle`, UML (`triangle`, `diamond`, `diamond-filled`) i ER (`er-one`, `er-only-one`,
  `er-zero-or-one`, `er-many`, `er-one-or-many`, `er-zero-or-many`); `connectorLabel()`, `CONNECTOR_LABEL_FIELD`.
- `@board/canvas-engine`: `connector-path.ts` (spłaszczanie trasy, punkt na odległości, przycinanie, pozycje etykiet,
  najbliższy slot) i `arrowheads.ts` (prymitywy grotów).
- Web: konektor rysowany jednym kształtem Konva (`connector-drawing.ts`) — linia przycięta pod pełnymi grotami, groty,
  etykiety z tłem; panel właściwości (listy grotów pogrupowane wg notacji, trzy pola etykiet); edycja etykiety
  podwójnym kliknięciem (slot najbliższy kliknięciu, tryb `EDITING_LABEL`).

Weryfikacja:

| Sprawdzenie                                                  | Wynik                                                                 |
| ------------------------------------------------------------ | --------------------------------------------------------------------- |
| format (pliki śledzone), lint, typecheck, `pnpm test`, build | OK — API 198, web 125, canvas-engine 97, contracts 56                 |
| `pnpm test:integration`                                      | OK — 72/72                                                            |
| Playwright full-stack `advanced-editor`                      | OK — 3/3 (nowy: etykiety + grot ER, zapis i przeładowanie)            |
| Ręcznie (zrzuty Playwright na stacku dev)                    | wszystkie notacje, podążanie za przeciąganym elementem, edycja inline |

Odstępstwa / decyzje:

- Etykiety jako trzy płaskie pola zamiast obiektu `labels` — łatki właściwości są scalane płytko, więc równoczesna
  edycja różnych slotów nie nadpisuje się.
- Jeden własny `Shape` Konva zamiast `Arrow` — ścieżka przeciągania (`element-drag.ts`) i eksport PNG bez zmian.
- Eksport PNG nie był sprawdzany ręcznie (używa tego samego `ConnectorNode`); granice eksportu obejmują etykiety
  (szerokość tekstu szacowana).
- Po przeglądzie końcowym: stare konektory dostają puste etykiety przy wejściu do store'a (inaczej cofnięcie edycji
  etykiety nie trafiało na serwer), pola etykiet są klikalne (trafienie i podwójne kliknięcie), szkic etykiety w
  panelu nie przechodzi na inny zaznaczony konektor.
- Do poprawy później: dłuższe etykiety końcowe są wyśrodkowane w swoim punkcie i mogą nachodzić na element.

**Następny krok:** 8b.2 — symbole schematu blokowego (osobny projekt).

## Faza 8b.2 – Symbole schematu blokowego i szybkie dokładanie kroku — ukończona (2026-12-04)

Projekt: `docs/superpowers/specs/2026-12-04-flowchart-symbols-design.md`, plan:
`docs/superpowers/plans/2026-12-04-flowchart-symbols.md`.

Zrobione:

- Kontrakty i silnik: nowe typy elementów `TERMINATOR`, `PARALLELOGRAM`, `SUBPROCESS`, `PREPARATION` (domyślnie
  160 × 120), geometria symboli i trafianie w obrys w `@board/canvas-engine`, plan kolejnego kroku (odstęp 80,
  wolne miejsce — maks. 20 prób).
- Web: rysowanie symboli i eksport PNG, menu „Flowchart” w pasku narzędzi (Start / end, Input / output, Subprocess,
  Loop), podpowiedź „Diamond (decision)”, uchwyty „+” przy zaznaczonym kształcie (komenda „następny krok” tworzy
  symbol i konektor przypięty do obu i otwiera edytor tekstu).
- Test E2E „flowchart: symbol, next step, reload” (`advanced-editor.spec.ts`): symbol, tekst, „+”, przeładowanie,
  dwa `TERMINATOR` i konektor przypięty do obu (sprawdzone przez API snapshotu).

Weryfikacja:

| Sprawdzenie                                 | Wynik                                                                                                    |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| format, lint, typecheck, `pnpm test`, build | OK — contracts 90, mindmap-engine 442, utils 6, canvas-engine 109, ui 7, API 304, api-client 15, web 724 |
| `pnpm test:integration`                     | OK — 109/109 (12 zestawów)                                                                               |
| Playwright full-stack (`test:e2e:stack`)    | OK — 63/63 (w tym „pans with Space…”, który wcześniej nie przechodził)                                   |

Lint: 0 błędów, 7 ostrzeżeń `react-refresh/only-export-components` (patrz „Do poprawy później”).

Ręczne sprawdzenie (stos dev, panel przeglądarki 800 × 600):

- Menu „Flowchart” działa; wszystkie 4 symbole się rysują.
- „+” po prawej: nowy krok 80 w prawo, z konektorem i natychmiastowym pisaniem; jedno cofnięcie usuwa krok
  i konektor, ponowienie je przywraca.
- Klik w pustym narożniku równoległoboku nie zaznacza go.
- „+” na dole przy przeszkodzie: krok przesunięty dalej w dół.
- Znalezione i naprawione: pływający pasek narzędzi pod kształtem zasłaniał dolne „+” (897015e).
- Niesprawdzone ręcznie: eksport PNG, przypadek ramki (pokryte testami jednostkowymi).

Naprawiony wcześniej znany problem z paskiem narzędzi (nie mieścił się w oknie 720 px): pasek jest ograniczony do
obszaru canvasu i przewijany, pozycja menu rozwijanego naprawiona, menu zamyka się przy przewijaniu i zmianie
rozmiaru (cc71b8a, 2dd76f5). Poprawki po końcowym review gałęzi: nowy krok jest przesuwany w widok, jeśli wypadł
poza ekran (I-2); wstawienie tekstu bez przewijania kontenera i jawne `padding` w edytorze tekstu (I-2, M-2); odstęp
tekstu terminatora liczony od krótszego boku (I-3); po wyborze symbolu myszą fokus nie wraca na przycisk menu, więc
Spacja nadal przesuwa canvas (M-1); nieprawidłowa zapisana wartość narzędzia schematu nie resetuje stylów pióra,
zakreślacza i tekstu (M-4).

Do poprawy później:

- Ostrzeżenia react-refresh: pomocnicze funkcje eksportowane z `next-step-handles.tsx`.
- Menu „Flowchart” nie zamyka się, gdy fokus klawiatury je opuści.
- `aria-label` pozycji menu przesłania tekst roli.
- `isNextStepSource` nie jest predykatem typu.
- Krok przesunięty poza ramkę źródła zostaje jej dzieckiem (specyfikacja: ten sam rodzic co źródło).
- Brakujące testy: tolerancja na nowych kształtach trafień, test płytkiej kopii, zablokowane miejsce na bokach innych
  niż prawy.
- Punkty zaczepienia w środkach prostokąta otaczającego (linie kończą się przed obrysem równoległoboku i sześciokąta).

Odstępstwa / decyzje:

- Punkty zaczepienia konektorów pozostają w środkach prostokąta otaczającego, więc linia kończy się nieco obok
  obrysu równoległoboku i sześciokąta.
- Źródło w zablokowanej ramce nie jest odrzucane (w tym edytorze ramki nie przenoszą blokady na zawartość).
- Konektor następnego kroku dołącza do ramek jak konektor narysowany ręcznie.
- `.superpowers` dodane do `.prettierignore` (lokalny katalog roboczy SDD).
- Narzędzia schematu blokowego nie mają skrótów jednoklawiszowych (wybór z menu „Flowchart”).

## Faza 8b.3 – Encje ER (tabele z kolumnami i relacje do wierszy) — ukończona (2026-12-04)

Projekt: `docs/superpowers/specs/2026-12-04-er-entities-design.md`, plan: `docs/superpowers/plans/2026-12-04-er-entities.md`.
Gałąź `feat/er-entities` (nie scalona do `main`).

Zrobione:

- Kontrakty i API: nowy element `ENTITY` (nazwa, kolumny z `id`, nazwą, typem, PK/FK, kolor nagłówka, rozmiar
  czcionki) oraz opcjonalne `columnId` w końcach konektora; walidacja po stronie API.
- Silnik: geometria wierszy encji (nagłówek = rozmiar czcionki × 2,2, wiersz 28 przy czcionce 14), punkty zaczepienia
  konektora w wierszach, trasa relacji do samej siebie (self-loop).
- Web: rysowanie i eksport PNG encji, komendy kolumn (dodaj, usuń, przenieś, zmień) jako osobne kroki cofania,
  edycja komórek w miejscu (Tab / Shift+Tab / Enter; Enter w ostatnim wierszu dodaje kolumnę), panel właściwości
  encji („Add column”, „Move up / Move down”, „Delete column”, PK, FK), narzędzie konektora przypina końce do
  wierszy (także relacje do tej samej encji), przycisk „Entity” w pasku narzędzi.
- Test E2E „entities: column relation survives reload and reorder” (`advanced-editor.spec.ts`): dwie encje, kolumna
  `user_id` (Enter w ostatnim wierszu), konektor z `orders.user_id` do `users.id`, przeładowanie, sprawdzenie przez
  API snapshotu, że oba końce zachowują `columnId`; przeniesienie kolumny w górę w panelu nie zmienia `columnId`
  końca konektora.

Weryfikacja:

| Sprawdzenie                                 | Wynik                                                                                                    |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| format, lint, typecheck, `pnpm test`, build | OK — contracts 96, mindmap-engine 442, utils 6, canvas-engine 116, ui 7, API 304, api-client 15, web 818 |
| `pnpm test:integration`                     | OK — 110/110 (12 zestawów)                                                                               |
| Playwright full-stack (`test:e2e:stack`)    | OK — 64/64 (z nowym testem encji)                                                                        |

Lint: 0 błędów, 7 ostrzeżeń `react-refresh/only-export-components` (jak w 8b.2).

Ręczna kontrola (przeglądarka, localhost): tworzenie encji i edytor nazwy, Tab/Enter dodaje kolumnę, Backspace w pustej usuwa, dwuklik w komórce typu, przełącznik FK w panelu, pętla relacji po prawej z er-many przy FK i er-only-one przy id, zmiana kolejności zachowuje końce, usunięcie kolumny → powrót na bok, cofnięcie przywraca. Nie sprawdzono ręcznie: eksportu PNG i podświetlenia wiersza podczas przeciągania.

Uwaga środowiskowa: przy obciążonym hoście (Docker VM) i po awaryjnych przebiegach Playwright (katalog
`apps/web/test-results` w montowanym wolumenie) pełny zestaw E2E masowo padał na niepowiązanych testach, a test
wydajności `use-layout` (2 000 tematów, < 16 ms) raz przekroczył próg (23 ms). Po usunięciu `test-results`, restarcie
`web` / `nginx` i uruchomieniu na spokojnym hoście wszystko przechodzi (64/64, web 818/818).

Do poprawy później:

- Podgląd rysowania encji pokazuje surową wysokość przeciągnięcia (wysokość encji jest wyprowadzana).
- Safari: `keyCode` 229 przy Enter w IME.
- Podgląd relacji do samej siebie podczas rysowania jest linią prostą.
- Puszczenie przycisku w odległości do 2 px poza krawędzią encji nic nie tworzy.
- Słabe lub brakujące testy: zmiana koloru nagłówka.
- Przeciągnięcie końca relacji kolumnowej narzędziem zaznaczania gubi wiersz (koniec wraca na bok encji albo staje się wolny w pętli).
- Po usunięciu kolumny(n) z pętli konektor degeneruje się do krótkiej/zerowej linii na boku encji.
- Zapisane wysokości encji nie są przeliczane przy wczytaniu (snapshot spoza edytora).
- Refine kontraktu akceptuje `columnId` na wolnym końcu lub końcu nie-encji.

Poprawki po przeglądzie końcowym (zrobione): reguła domenowa API odrzuca konektor z obydwoma końcami na tym samym
elemencie, jeśli nie jest to ENCJA (`assertConnectorEndpoints`, test jednostkowy + integracyjny 422); panel ukrywa
Rotation, Height i Keep aspect ratio dla encji; przeciąganie i transformer wyłączone także podczas edycji encji
(`EDITING_ENTITY`); test „jeden prostokąt” sprawdza zachowane zachowanie; E2E sprawdza właściwą encję `users`,
kolejność kolumn i zapadnięcie się narysowanego konektora z 28 do płaskiej linii (zapisane punkty końców nie są
źródłem prawdy dla końców przypiętych — geometrię liczy render).

Odstępstwa / decyzje:

- Podwójny klik jest kierowany przez `activateElement` (jedno miejsce decyduje, co otwiera edycję elementu).
- Scalanie kroków cofania jest przerywane dla komend encji (`breakUndoMerge`), żeby żadna zmiana kolumny nie wchodziła
  w sąsiedni krok.
- Przeciągnięcie w obrębie tego samego prostokąta zachowuje stare zachowanie (konektor do wolnego punktu).
- Flaga `strict` w `moveConnectorEnd`.
- Równoczesna edycja różnych kolumn jednej encji przez dwóch użytkowników: jedna wygrywa (zaakceptowane — encja jest
  jednym elementem w modelu współpracy).

## Faza 8b.4 – Klasa UML — ukończona (2026-12-05)

Projekt: `docs/superpowers/specs/2026-12-05-uml-class-design.md`. Gałąź `feat/uml-class` (nie scalona do `main`).
Kolejność 8b.4 / 8b.5 ustalona z użytkownikiem: klasa → diagram stanów → diagram sekwencji (pełny: komunikaty
przypięte do linii życia) → 8b.5. Użytkownik poprosił o start bez dalszych pytań — decyzje projektowe są moje
(opisane w projekcie); osobnego pliku planu nie pisałem (odstępstwo od trybu 8b.2/8b.3, zakres był lustrzany do encji).

Zrobione:

- Kontrakty i API: element `UML_CLASS` (nazwa, stereotyp, `abstract`, listy `attributes` / `methods` z `id`, tekstem
  i flagą `static`, id unikalne w obu listach, ≤ 100 na sekcję, kolory, rozmiar czcionki).
- Silnik: `uml-class.ts` — układ sekcji (linia stereotypu, nazwa, wiersze, pusta sekcja jako wąski pasek), wysokość,
  trafienie w nagłówek / wiersz / pustą sekcję, prostokąt wiersza.
- Web: uogólnienie „wysokość wyprowadzana, bez obrotu” z encji na encję i klasę (`hasDerivedHeight`,
  `derivedHeightOf`, `normalizeBox(type, box, derivedHeight)`, store, transformer, panel geometrii); rysowanie klasy
  (stereotyp «…», nazwa pogrubiona, kursywa dla abstrakcyjnej, podkreślenie statycznych); edytor w miejscu
  (`EDITING_UML_CLASS`: Enter dodaje następny element, Enter / Escape na pustym usuwa go i zamyka, Tab / Shift+Tab
  przez nazwę i wszystkie elementy, Backspace na pustym usuwa); dwuklik w pustą sekcję dodaje element; komendy jako
  osobne kroki cofania; panel „Class” (stereotyp, abstract, rozmiar czcionki, listy z tekstem, static, przenoszeniem,
  usuwaniem i dodawaniem); menu „UML” w pasku narzędzi (wspólny `ToolMenu` wydzielony z menu Flowchart).

Weryfikacja:

| Sprawdzenie                                 | Wynik                                                                                                     |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| format, lint, typecheck, `pnpm test`, build | OK — contracts 101, mindmap-engine 442, utils 6, canvas-engine 121, ui 7, API 306, api-client 15, web 842 |
| `pnpm test:integration`                     | OK — 112/112 (12 zestawów)                                                                                |
| Playwright full-stack (`test:e2e:stack`)    | OK — 65/65 (nowy test „UML class: …”)                                                                     |

Lint: 0 błędów, 7 wcześniejszych ostrzeżeń `react-refresh/only-export-components`. Pierwszy pełny przebieg testów
padł raz na teście wydajności `use-layout` (21 ms > 16 ms, obciążony host z Dockerem); osobno przechodzi.
Stack Compose trzeba było przebudować (`up --build --renew-anon-volumes`): kontener miał stary `dist` kontraktów.

Ręczna kontrola (przeglądarka, localhost): menu UML → Class, edytor nazwy, dwuklik w pustą sekcję atrybutów, Enter
dodaje kolejne, Enter na pustym kończy, stereotyp «interface», kursywa abstract, podkreślona metoda statyczna,
transformer tylko z uchwytami lewo/prawo. Nie sprawdzono ręcznie: eksportu PNG klasy, cofania w przeglądarce.

Do poprawy później:

- Podgląd rysowania klasy pokazuje surową wysokość przeciągnięcia (jak przy encji).

## Faza 8b.4 – Diagram stanów UML — ukończony (2026-12-05)

Projekt: `docs/superpowers/specs/2026-12-05-uml-state-diagram-design.md` (mała zmiana). Gałąź `feat/uml-state`
(odgałęziona od `feat/uml-class`, nie scalona do `main`).

Zrobione:

- Nowy kształt `FINAL_STATE` (kontrakty, API, model web, rysowanie jako pierścień z kropką, edytor tekstu, panel);
  nie jest źródłem „+” następnego kroku.
- Presety narzędzi: `createTool(id, type, preset)` (rozmiar przy kliknięciu, nadpisane właściwości, otwarcie edytora
  tekstu) i `addElement(type, rect, properties?)`. Menu UML: State (zaokrąglony prostokąt, edytor tekstu od razu),
  Initial state (ciemne koło 28 × 28), Final state, Choice (romb 40 × 40), Fork / join (ciemny pasek 120 × 8).
  Przejścia to konektory z etykietami (8b.1).
- Menu narzędzi (`ToolMenu`) mieści się w niskim oknie: szacunek 60 px na pozycję i przewijanie listy.

Weryfikacja:

| Sprawdzenie                                 | Wynik                                                                                                     |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| format, lint, typecheck, `pnpm test`, build | OK — contracts 102, mindmap-engine 442, utils 6, canvas-engine 121, ui 7, API 306, api-client 15, web 847 |
| `canvas.int-spec.ts`                        | OK — 15/15 (nowy round-trip `FINAL_STATE`)                                                                |
| Playwright full-stack                       | OK — 66/66 (nowy test „UML state diagram: …”)                                                             |

Ręczna kontrola (przeglądarka, localhost): wszystkie pozycje menu UML, stan z dwiema liniami tekstu
(`Idle` / `entry / reset()`), pierścień stanu końcowego, romb wyboru, menu w niskim oknie.

Do poprawy później:

- „+” następnego kroku przy stanie początkowym (koło) tworzy kolejne koło zamiast stanu.

## Faza 8b.5 – Procesy biznesowe (BPMN) — ukończone (2026-12-05)

Projekt: `docs/superpowers/specs/2026-12-05-bpmn-processes-design.md` (decyzje agenta — użytkownik prosił o start bez
pytań). Gałąź `feat/bpmn` (odgałęziona od `feat/uml-sequence`, nie scalona do `main`).

Zrobione:

- Kontrakty / API: kształty `INTERMEDIATE_EVENT`, `GATEWAY_EXCLUSIVE`, `GATEWAY_PARALLEL`, `GATEWAY_INCLUSIVE`;
  opcjonalne `lanes` (1–50, unikalne id, `size` > 0 jako waga) we właściwościach `FRAME` — ramka z torami to basen.
- Silnik: `pool.ts` (`laneBands` proporcjonalnie do wag, ostatni tor do dołu; `laneAt`).
- Web: rysowanie basenu (pasek nagłówka z nazwami torów pionowo, linie między torami), podwójny pierścień zdarzenia
  pośredniego, romby bramek ze znacznikami ×, +, ○; menu BPMN (Task, Start / Intermediate / End event, trzy bramki,
  Pool); narzędzie Pool (800 × 400, dwa tory, przechwytuje elementy pod spodem jak ramka); komendy torów (nazwa,
  wysokość — basen rośnie / maleje o różnicę, dodaj ze średnią wysokością, usuń — nigdy ostatni, przesuń) jako
  pojedyncze kroki cofania; panel „Lanes”; edytor nazwy toru w miejscu (dwuklik w pasek nagłówka, `EDITING_LANE`).
- Poprawka znaleziona w E2E: szybkie kliknięcie tuż po poprzednim (okno dwukliku Konvy) przy tworzeniu elementu w
  basenie otwierało edytor tytułu basenu zamiast tekstu nowego zadania. `activateElement` nic nie robi, gdy trwa inna
  interakcja lub edycja innego elementu (edycja tego samego elementu — np. inna komórka encji — nadal działa).

Weryfikacja:

| Sprawdzenie                                 | Wynik                                                                                                     |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| format, lint, typecheck, `pnpm test`, build | OK — contracts 110, mindmap-engine 442, utils 6, canvas-engine 129, ui 7, API 307, api-client 15, web 883 |
| `canvas.int-spec.ts`                        | OK — 17/17 (nowy round-trip basenu z torami i bramki w nim)                                               |
| Playwright full-stack                       | OK — 68/68 (nowy test „BPMN: …”)                                                                          |

Lint: 0 błędów, 7 wcześniejszych ostrzeżeń `react-refresh/only-export-components`.

Ręczna kontrola (przeglądarka, localhost): menu BPMN, basen z dwoma torami, zadanie z edytorem tekstu w basenie,
trzy bramki ze znacznikami, zdarzenie pośrednie. Nie sprawdzono ręcznie: eksportu PNG basenu, panelu torów w
przeglądarce (pokryty testem komponentu), edytora nazwy toru (pokryty E2E).

Do poprawy później:

- Przeciąganie granic torów na płótnie (teraz tylko panel).
- Baseny pionowe, znaczniki zdarzeń (czas, wiadomość) i zadań.

## Faza 8b.4 – Diagram sekwencji UML — ukończony (2026-12-05); Faza 8b.4 ukończona

Projekt: `docs/superpowers/specs/2026-12-05-uml-sequence-diagram-design.md` (wariant pełny wybrany przez
użytkownika: komunikaty przypięte do linii życia na swojej wysokości, paski aktywacji). Gałąź `feat/uml-sequence`
(odgałęziona od `feat/uml-state`, nie scalona do `main`).

Zrobione:

- Kontrakty / API: typ `LIFELINE` (nazwa, `kind` object/actor, `activations` ≤ 100, kolory, czcionka; min. 60 × 80),
  opcjonalne `lifelineY` w końcówce konektora; reguła tego samego elementu dopuszcza dwie wysokości na jednej linii
  życia (kontrakt) oraz `LIFELINE` w regule domenowej API.
- Silnik: `lifeline.ts` (układ głowy obiekt/aktor, przycinanie wysokości, pasek pod punktem, wiersz końcówki z
  `left` / `right`), `ConnectorEnd.row` z opcjonalnymi `left` / `right` — pętla do siebie działa bez zmian.
- Web: rysowanie (głowa lub ludzik, przerywana linia, białe paski; klik łapie tylko głowa i pas wokół linii),
  edytor nazwy w miejscu (`EDITING_LIFELINE`), dwuklik na linii dodaje pasek 60 wycentrowany na kliknięciu,
  komendy (nazwa, rodzaj, czcionka, paski — każda jednym krokiem cofania), panel (Object/Actor, czcionka, lista
  pasków), rodzaje komunikatu w sekcji konektora (Synchronous / Asynchronous / Reply), brak obrotu.
- Narzędzie konektora: koniec na linii życia dostaje `lifelineY`; komunikat do innej linii jest poziomy; ta sama
  linia (≥ 8 różnicy) daje komunikat do siebie; nowy komunikat między liniami jest prosty i synchroniczny.
  Przeciąganie uchwytu końca przypina na nowej wysokości. Menu UML: Lifeline i Actor.

Decyzje budującego: linia życia jest wycentrowana na kliknięciu (jak inne narzędzia), nie głową na kursorze;
paski aktywacji edytuje się w panelu (przeciąganie krawędzi na płótnie — możliwa kontynuacja).

Weryfikacja:

| Sprawdzenie                                 | Wynik                                                                                                     |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| format, lint, typecheck, `pnpm test`, build | OK — contracts 105, mindmap-engine 442, utils 6, canvas-engine 126, ui 7, API 307, api-client 15, web 864 |
| `canvas.int-spec.ts`                        | OK — 16/16 (nowy round-trip linii życia i komunikatów z `lifelineY`)                                      |
| Playwright full-stack                       | OK — 67/67 (nowy test „UML sequence diagram: …”: komunikat podąża za przesuniętą linią życia)             |

Lint: 0 błędów, 7 wcześniejszych ostrzeżeń `react-refresh/only-export-components`. Stack Compose przebudowany
(`up --build --renew-anon-volumes`) po zmianie kontraktów.

Ręczna kontrola (przeglądarka, localhost): menu UML → Actor i Lifeline, edytor nazwy, komunikat poziomy między
liniami, dwuklik na linii dodaje pasek, odpowiedź zaczyna się na krawędzi paska, Reply rysuje przerywaną linię z
otwartym grotem, brak uchwytu obrotu. Nie sprawdzono ręcznie: eksportu PNG, komunikatu do siebie w przeglądarce
(pokryty testem jednostkowym).

Do poprawy później:

- Przeciąganie krawędzi pasków aktywacji na płótnie (teraz tylko panel).
- Przyciski w wąskim panelu (Synchronous / Asynchronous / Reply, Straight / Elbow / Curved) są przycięte z prawej.

## Poprawki edytora: zoom, menu kontekstowe, style narzędzi, wklejanie tekstu — ukończone (2026-12-02)

Decyzje: ADR-019.

Zrobione:

- Kółko myszy / przewijanie dwoma palcami przesuwa widok; zoom tylko z ⌘ (Ctrl na innych systemach, gest pinch
  działa nadal). Shift + kółko przesuwa w poziomie; delty w liniach (Firefox) przeliczane na piksele
  (`utils/wheel.ts`).
- Menu kontekstowe (`@radix-ui/react-context-menu` 2.4.1 w `@board/ui`): prawy klik zaznacza kliknięty element (jeśli
  nie był w zaznaczeniu) — wytnij, kopiuj, wklej, duplikuj, kolejność (podmenu), grupuj / rozgrupuj, zablokuj /
  odblokuj, usuń; na pustym canvasie: wklej tutaj, zaznacz wszystko, dopasuj widok. Tablice tylko do odczytu: kopiuj,
  zaznacz wszystko, dopasuj widok.
- Opcje narzędzia (panel po prawej, gdy aktywne jest pióro, zakreślacz lub tekst): kolor z palety lub własny, grubość
  linii, styl tekstu; zapamiętywane w `localStorage` (`useToolStyleStore`).
- Tekst: nowe opcjonalne właściwości `fontWeight`, `fontStyle`, `textStyle` w kontraktach; panel właściwości ma styl
  (Heading 1–3, Paragraph, Small text), rozmiar, B / I; wysokość pola dopasowuje się do nowego rozmiaru. Renderowanie
  na canvasie, w edytorze tekstu i w eksporcie PNG (ten sam komponent).
- Wklejony zwykły tekst tworzy pole tekstowe w miejscu kursora (styl narzędzia tekstu, zawijanie przy 480).
- Własny kolor w panelu właściwości dla wszystkich elementów z kolorem.

Weryfikacja:

| Sprawdzenie                                       | Wynik                                                                                |
| ------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `pnpm format:check`, `lint`, `typecheck`, `build` | OK                                                                                   |
| `pnpm test --force`                               | OK — API 198, web 156, canvas-engine 97, contracts 58, api-client 13, ui 5, utils 6  |
| `pnpm test:integration`                           | OK — 72/72                                                                           |
| Playwright full-stack, dev                        | OK — 42/42 (nowy `editor-tools` ×4; test zoomu i pomiar wydajności z ⌘/Ctrl + kółko) |
| Ręcznie (zrzuty Playwright)                       | panel opcji pióra, menu kontekstowe na tekście, nagłówek pogrubiony + kursywa        |

**Uwaga operacyjna:** stack dev przebudowany z `--renew-anon-volumes` (nowa zależność w `@board/ui`).

Odstępstwa / ograniczenia:

- Spec 23 „Mouse wheel zoom” zastąpione przez ⌘/Ctrl + kółko (ADR-019).
- Pogrubienie / kursywa tylko dla pól tekstowych (nie dla karteczek i kształtów).
- Wklejanie z menu kontekstowego wymaga zgody przeglądarki na odczyt schowka; Ctrl/⌘ + V działa bez niej.
- Naprawione przy okazji: klawisze wciśnięte w otwartym menu (Escape, strzałki) nie uruchamiają skrótów edytora.
- Eksport PNG z pogrubionym tekstem nie był sprawdzany ręcznie (ten sam komponent `ElementBody`).

## Faza 8c MM1 – Mapy myśli: fundament i pisanie z klawiatury — ukończone (2026-12-02)

Projekt: `docs/superpowers/specs/2026-12-02-mind-maps-design.md`, plan:
`docs/superpowers/plans/2026-12-02-mind-maps-mm1-foundation.md`, decyzje: ADR-020.

Zrobione:

- Boards: `Board.kind` (`WHITEBOARD` | `MIND_MAP`, enum `board_kind`, migracja `20261202134308_board_kind`, istniejące
  tablice = `WHITEBOARD`), `kind` w `BoardAccessSummary`; canvas i bramka WebSocket odrzucają mapy myśli
  (`409 WRONG_BOARD_KIND`).
- Kontrakty `@board/contracts/mindmaps`: tematy, ustawienia, operacje (`ADD_TOPIC`, `UPDATE_TOPIC`, `MOVE_TOPIC`,
  `DELETE_TOPIC`, `RESTORE_TOPIC`, `UPDATE_MAP`), wyniki z `resolutions`, zmiany, stan widoku.
- Moduł `apps/api/src/modules/mindmaps` (pełne warstwy): `MindMap`, `Topic`, `TopicTree`; Prisma
  (`mindmaps.prisma`, migracja `20261202135328_mindmaps`), dziennik `mind_map_operations`, read model z wirtualnym
  korzeniem „Central Topic” (id = id tablicy); reguły strukturalne (ponowne podpięcie do najbliższego żywego przodka,
  odrzucenie tylko ruchu tworzącego cykl); REST `/v1/boards/:boardId/mindmap` (snapshot, operations, changes, view).
- `@board/mindmap-engine` (czysty TS): drzewo, kolejność (klucze ułamkowe, ponowne kluczowanie remisów), układy
  `MAP` / `LOGIC_RIGHT` / `ORG_DOWN`, edycje struktury, nawigacja przestrzenna.
- Web `features/mindmaps`: store (Zustand) z historią undo/redo, widok mapy na Konva (culling, przeciąganie do zmiany
  rodzica / kolejności, zaznaczanie prostokątem, plakietka zwiniętych potomków, uchwyt „+”, menu kontekstowe), nakładka
  edycji tytułu, model klawiatury w stylu XMind (okno skrótów z przycisku w pasku), widok konspektu (DOM, ta sama
  klawiatura), zwijanie per użytkownik zapisywane na serwerze, synchronizacja z kolejką offline (IndexedDB
  `board-mindmaps` / `queues`, Web Locks `mindmap-queue:<clientId>`, przejmowanie kolejek zamkniętych kart).
- Dashboard: wybór „Type” (Whiteboard | Mind map) w oknie „New board”, ikona mapy na karcie tablicy.
- Nowa zależność dev: `fake-indexeddb` **6.2.8** (`engines.node: >=18`, bez zależności i peer deps).
- E2E `apps/web/e2e/stack/mindmap.spec.ts` (6 testów): pisanie z klawiatury + przeładowanie, polskie znaki rozpoczynają
  edycję, przeciągnięcie tematu na inny (zmiana rodzica) i kliknięcie plakietki zwinięcia na mapie, edycje offline
  przetrwają zamknięcie karty, viewer zwija, ale nie edytuje, whiteboard nadal otwiera edytor canvasu.
- Poprawka znaleziona przez E2E: edytor montowany, odmontowany i od razu montowany ponownie (przy otwieraniu mapy)
  przejmował kolejkę w pierwszym, już rozłączonym połączeniu i ją porzucał — zmiany offline czekały do kolejnego
  otwarcia. `connectMindMapSync` czeka teraz, aż wszystkie wcześniej rozłączone edytory zwolnią blokady kolejek
  (łańcuch obietnic, oczekiwanie na każdy ograniczone do 5 s, żeby zawieszone żądanie nie blokowało przejęcia do końca
  sesji); testy jednostkowe w `mindmap-sync.test.ts`. Test E2E offline sprawdza, że temat pojawia się w ponownie
  otwartym edytorze i kolejka w IndexedDB znika (bez poprawki test nie przechodzi — sprawdzone).

Weryfikacja (uruchomione w worktree `feat/mind-maps`):

| Sprawdzenie                                                                                                         | Wynik                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm build`                                                    | OK                                                                                                      |
| `pnpm test`                                                                                                         | OK — API 236, web 253, mindmap-engine 143, canvas-engine 97, contracts 66, api-client 15, utils 6, ui 5 |
| `pnpm test:integration`                                                                                             | OK — 89/89 (12 suites)                                                                                  |
| Playwright full-stack (`playwright test --config playwright.stack.config.ts`, `E2E_BASE_URL=http://localhost:8088`) | OK — 48/48 (w tym nowe `mindmap` ×6); `mindmap` dodatkowo `--repeat-each=3`: 18/18                      |

Stack do E2E uruchomiony jako osobny projekt Compose (`docker compose -p mm-e2e -f docker-compose.yml -f
docker-compose.dev.yml -f <tymczasowy override> up --build --renew-anon-volumes -d --wait`): nginx na porcie 8088,
bez publikowania portów Postgresa / Redisa / MinIO / API, `WEB_URL` i `S3_PUBLIC_ENDPOINT` na `http://localhost:8088`,
osobne tagi obrazów (`mm-e2e/*`), żeby nie nadpisać obrazów głównego stacku dev. Po testach `down -v` tylko tego
projektu. Override nie jest w repozytorium.

Decyzje (rulingi) w trakcie MM1:

- R1: `Topic.isRoot` = `id === boardId` (nie `parentId === null` — tematy swobodne w MM3).
- R2: moduł mindmaps ma własny `BatchBoardMismatchException` (`BOARD_MISMATCH`) — moduły nie importują cudzej domeny.
- R3: migracje generowane na tymczasowym Postgresie (port 55432), nigdy na bazie głównego stacku.
- R4: `@board/mindmap-engine` nie zależy od `@board/contracts`.
- R5: E2E na osobnym projekcie Compose `-p mm-e2e` na innym porcie (jak wyżej).
- R6: „usuń, zachowując dzieci” = Shift + Delete / Shift + Backspace (⌘ + Shift + Backspace otwiera w macOS
  czyszczenie historii przeglądarki).
- R7: odrzucona (4xx) paczka jest dzielona na połowy (nowe `operationId`) aż do wyizolowania błędnych operacji;
  reszta zostaje zapisana, porzucone tytuły są pokazywane w komunikacie; `TOPIC_EXISTS` przy ADD → pobranie zmian i
  `RESTORE_TOPIC`.
- Dodatkowo: `addSibling` przy dziecku korzenia dziedziczy stronę sąsiada; `MindMapJournalResult` zawiera
  `resolutions` (ponowienie duplikatu zwraca je klientowi).

Odstępstwa od planu / specyfikacji:

- Odpowiedź commitu nie zawiera cudzych zmian (spec: „response includes the operations committed since
  baseRevision”) — gdy rewizja po commicie przeskakuje, klient pobiera `changes?afterRevision=`; także po powrocie do
  karty.
- „Usuń, zachowując dzieci” na Shift + Delete / Shift + Backspace zamiast ⌘ + Shift + Backspace (R6).
- Okno skrótów otwierane przyciskiem „Keyboard shortcuts” w pasku; `?` działa tylko, gdy nic nie jest zaznaczone
  (inaczej jest zwykłym znakiem rozpoczynającym edycję).
- Stan widoku zawiera tylko zwinięte tematy (bez ostatniego viewportu); brak domyślnego zwijania poziomów > 3 na
  mapach powyżej 300 tematów.
- Korzeń jest tworzony leniwie przy pierwszym commicie (wirtualny korzeń w read modelu) zamiast przez zdarzenie /
  port przy tworzeniu tablicy.
- Test E2E „polskie znaki”: `page.keyboard.type('ąść')` wysyła znaki spoza układu US jako samo wstawienie tekstu bez
  `keydown`, czego prawdziwa klawiatura nie robi — klawisze są wysyłane przez CDP (`Input.dispatchKeyEvent` z
  `key: 'ą'`). Test „viewer” używa domyślnej roli VIEWER członka workspace'u (bez jawnego nadania roli).
- Duplikowanie mapy nie kopiuje jej treści (MM4).
- Liczby w tabeli: `pnpm test` / integracyjne / pełny E2E z pierwszego przebiegu; po poprawkach z review ponownie
  uruchomione: testy web (253), `mindmap` E2E `--repeat-each=3` (18/18), lint, typecheck, format:check.

Znane ograniczenia (widoczne dla użytkownika):

- Konspekt nie ma zaznaczania wielu tematów ani menu kontekstowego; zaznaczony temat ukryty przez zwinięcie nie jest
  wyróżniony w konspekcie; mapa dopasowuje się ponownie po przełączeniu z konspektu.
- Edycja tytułu tematu po lewej stronie mapy rozszerza pole w prawo.
- Zmiana uprawnień w trakcie otwartej sesji nie przełącza edytora w tryb tylko do odczytu (dopiero po ponownym
  otwarciu); wygasła sesja (401) jest ponawiana bez końca z komunikatem „Connection problem”.
- Porzucona własna operacja cofa nowszą lokalną edycję tego samego tematu (jej tytuł trafia do tekstu do skopiowania);
  zapis kolejki przy `pagehide` jest asynchroniczny (best effort, zwykle zapisana już wcześniej po 100 ms).
- Brak współedycji na żywo: dwie osoby widzą swoje zmiany dopiero po zapisie lub powrocie do karty.
- Wydajność: zapis paczki 200 operacji robi wiele zapytań (sprawdzanie przodków per operacja) — do optymalizacji przy
  dużych mapach.

Poprawki po końcowym review całej gałęzi:

- Krytyczne (R8): klucz główny `mind_map_topics` to `(board_id, id)` (migracja
  `20261202161855_mindmap_topics_board_scoped_ids`, wygenerowana na tymczasowej bazie). Wcześniej inny użytkownik mógł
  dodać na swojej mapie temat o id cudzej tablicy i zająć wiersz jej korzenia (leniwy insert `ON CONFLICT DO NOTHING`)
  — cudza mapa zostawała bez korzenia. Id tematów są unikalne tylko w obrębie tablicy (`existsElsewhere` usunięte;
  ADD nadal odrzuca id istniejące na tej mapie, także usunięte), `lock()` rzuca błąd wewnętrzny, gdy korzenia brak.
- Szybki powrót do mapy: nowy edytor po zwolnieniu kolejek przez poprzedni najpierw pobiera zmiany (`sync.pull()`),
  potem adoptuje kolejki — bez nieaktualnej treści i konfliktu przy następnej edycji.
- 403 bez powodu dotyczącego tablicy (CSRF / Origin) nie cofa pracy: paczka zostaje i jest ponawiana (status
  `error`); tylko `BOARD_PERMISSION_DENIED` itd. cofa / porzuca zmiany.
- Błąd zapisu IndexedDB: stały komunikat „Offline protection unavailable…” do zamknięcia edytora (zamiast statusu
  nadpisywanego przez kolejny zapis).
- Mod + Z / Y / Shift + O dopasowywane także po `event.code` na układach nie-łacińskich (znak łaciński ma
  pierwszeństwo — Dvorak, AZERTY); obcinanie tytułu nie dzieli par surogatów.
- Weryfikacja: format:check, lint, typecheck, build OK; `pnpm test` (API 237, web 262, mindmap-engine 143,
  canvas-engine 97, contracts 66, api-client 15, utils 6, ui 5); integracyjne 92/92; `mindmap` E2E na stacku
  `mm-e2e` `--repeat-each=2` 12/12.

**Następny krok:** MM2 — treść tematów (notatki, markery, etykiety, hiperłącza, obrazy, style), wyszukiwanie,
pozostałe układy i motywy.

## MM2 – Task 4: ikony markerów i renderowanie notatek

- Zależność: `react-markdown` **10.1.0** (web, wersja przypięta). Sprawdzone `npm view`: peer `react >=18`, `@types/react >=18`
  (mamy React 19.3.1), brak pola `engines` (Node 24 OK), czysty ESM (`type: module`) bez efektów ubocznych w DOM, więc
  działa w SSR TanStack Start (`ssr.noExternal` przy `vite build`). Surowy HTML jest wyłączony (domyślnie, bez
  `rehype-raw`) — wyświetlany jako tekst; `urlTransform` dopuszcza tylko absolutne `http(s):` i `mailto:` (po review
  rundy 1 bez adresów względnych — decyzja kontrolera, ADR-020 addendum), obrazy Markdown są wyświetlane jako linki
  (nigdy `<img>`); linki mają `target="_blank" rel="noopener noreferrer"`.
- `@board/ui`: nowa zależność workspace `@board/contracts` (tylko typy `MarkerId`); `MarkerIcon`, `markerSvg`,
  `markerDataUrl`, `markerImage(id, size)` (cache, błąd poza przeglądarką zamiast użycia `Image` na poziomie modułu).
  Grafika markerów oryginalna (proste kształty SVG).
- Web: `NoteView`, `NoteEditor` (zakładki Edit/Preview, commit na blur i Mod+Enter, tylko gdy tekst się zmienił).
- Zweryfikowano: testy `note-view` (4), `note-editor` (2), `marker-svg` (2).

## MM2 – Task 5: web – treść tematów, panel boczny, obrazy, motywy i układy

- Rysowanie: `layoutTopic(topic, resolvedStyle, imageSize)` / `measureTopic(topic, style)` w `measure-topic.ts` —
  obraz nad tytułem (szerokość `image.width`, wysokość z proporcji wczytanego obrazu, do tego czasu 0,75), wiersz
  markerów (16 px + 4 px odstępu na marker), tytuł z czcionką stylu (rozmiar, pogrubienie, kursywa), ikony notatki i
  linku za tytułem, wiersz etykiet pod spodem; `ELLIPSE` powiększa pudełko o √2. `measureTopic(title, level)` zostaje
  dla wywołań tylko z tytułem (MM1). `TopicNode` rysuje dokładnie ten układ: kształty RECT/ROUNDED/ELLIPSE/UNDERLINE/
  NONE, markery (`markerImage`), obraz (`useAssetImage`; brakujący obraz = szare pole z ikoną „broken image” w zapisanej
  szerokości), klik w ikonę notatki otwiera notatkę w panelu, klik w ikonę linku otwiera URL w nowej karcie
  (`noopener,noreferrer`).
- Układ mapy: `computeMapLayout` rozwiązuje styl każdego tematu (`resolveTopicStyle` z motywem, poziomem,
  `branchIndexOf` i `branchColoring`) i przekazuje do silnika faktyczny `layout` i `lineStyle`; gałęzie mają kolor i
  grubość linii z motywu, tło mapy z motywu. Pomiar odświeża się po wczytaniu obrazu (`useAssetImagesVersion`).
- Store: `updateTopics(ids, changes | fn)` i `updateSettings(changes)` — każde jedna zmiana i jeden krok cofania;
  `setLayout` deleguje do `updateSettings` (przełączenie układu nigdy nie zmienia `side`).
- Sync: `diffTopic` wysyła wszystkie zmienione pola treści w `UPDATE_TOPIC.changes` (równość: niezależna od kolejności
  kluczy, `null` ≈ brak, tablice wrażliwe na kolejność); `ADD_TOPIC` z treścią poza tytułem jest `partial` (treść idzie
  następnym `UPDATE_TOPIC`); `UPDATE_MAP` niesie zmienione `layout`/`theme`/`branchColoring`/`lineStyle`. Historia
  porównuje i przywraca te same pola. Pomocnicze funkcje równości w `model/topic-content.ts`.
- Panel boczny (przełącznik w pasku narzędzi, stan otwarcia w `localStorage` `board.mindmap.sidePanel`): zakładki
  Format (kształt, wypełnienie, obramowanie, kolor tekstu – próbki, własny kolor zatwierdzany po zamknięciu pickera,
  „Theme colour”; rozmiar czcionki, pogrubienie, kursywa, ostrzeżenie o kontraście < 4,5, `Reset style`; układ,
  motyw, kolorowanie gałęzi, styl linii), Markers (siatka na grupę, marker z tej samej grupy zastępuje obecny), Notes
  (`NoteEditor`/`NoteView`). Etykiety i hiperłącze w popoverach (z panelu lub skrótem), obraz tematu: dodaj/zamień,
  szerokość, usuń.
- Pasek narzędzi: wybór układu (5 opcji), motyw, przycisk panelu.
- Skróty: Mod+1…9 priorytet, Mod+0 usuwa (dopasowanie też po `event.code` `DigitN`, np. AZERTY),
  **Mod+Shift+Enter** notatka (decyzja kontrolera: Mod+Shift+N rezerwują Chrome/Firefox/Safari), Mod+L etykiety,
  Mod+K hiperłącze — handler wywołuje `preventDefault`, więc Mod+L (pasek adresu) i Mod+K (wyszukiwarka w Firefoksie)
  nie trafiają do przeglądarki. Nowa sekcja „Content” w oknie skrótów. Niezweryfikowane ręcznie w przeglądarkach.
- Odstępstwo (decyzja kontrolera M2): przeniesione do `apps/web/src/lib/assets/` — `asset-upload.ts`
  (`isSupportedImage`, `readImageSize`, `uploadImageAsset`, `uploadErrorMessage`) i `asset-image.ts` (dawne
  `features/canvas/hooks/use-asset-image.ts`, plus `assetImageSize`, `useAssetImagesVersion`); canvas i mapy myśli
  importują stamtąd. Nowy `stores/side-panel-store.ts` i `model/map-options.ts` (poza listą plików briefu).
- Zweryfikowano: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (web 38 plików / 310 testów),
  `pnpm --filter @board/web build` (edytor jest ładowany leniwie tylko na kliencie — `react-markdown` trafia do chunku
  `mindmap-editor` klienta, build SSR przechodzi).
- Poprawki po review (runda 1): szkice w panelu (notatka, rozmiar czcionki, kolor, szerokość obrazu) trafiają zawsze do
  tematów, na których edycję zaczęto — kontrolki tematu są tworzone na nowo dla każdego zaznaczenia, a niezatwierdzony
  szkic zapisuje się przy odmontowaniu; `Reset style` aktywny, gdy którykolwiek zaznaczony temat ma nadpisania;
  odrzucony obraz (`ASSET_NOT_USABLE`) daje komunikat „…this image can't be used on this map.”; link dłuższy niż 2048
  znaków po normalizacji jest odrzucany z komunikatem; obrazy wczytują się z efektu (nie z renderu), a ponowne pomiary po
  wczytaniu obrazów są łączone w jedną klatkę (`requestAnimationFrame`).

## MM2 – Task 6: wyszukiwanie, E2E, dokumentacja — Faza 8c MM2 ukończona (2026-12-02)

- Wyszukiwanie (`components/search-bar.tsx`): Mod+F otwiera pasek (ponowne Mod+F wraca do pola i zaznacza zapytanie),
  `searchTopics` po tytule, notatce i etykietach (bez wielkości liter i znaków diakrytycznych, `zolw` → `Żółw`),
  licznik `n / total`, Enter / Shift+Enter następne / poprzednie (z zawijaniem), Escape zamyka. Przejście do trafienia
  zaznacza temat i centruje na nim mapę (gdy zwijanie się zmieniło — w następnym układzie, na nowej pozycji); w
  konspekcie przewija do wiersza. Mod+F działa też z fokusem na przycisku (pasek narzędzi, zakładki panelu); w polach
  tekstowych zostaje wyszukiwanie przeglądarki.
- Rozwijanie na czas wyszukiwania: osobny zbiór `searchRevealed` w store (`revealForSearch`, `endSearchReveal`,
  `keepSearchReveal`, `isFolded`) — nigdy nie trafia do view state (`collapsed` bez zmian). Rozwinięte są tylko
  zwinięte przodki bieżącego trafienia; zamknięcie wyszukiwania zwija je z powrotem (zaznaczenie wewnątrz przechodzi na
  zwinięty temat), chyba że użytkownik edytował coś w środku — wtedy rozwinięcie staje się zwykłym (zapisywanym).
  Układ, komendy zwijania i menu kontekstowe używają `isFolded`.
- Skrót Mod+F w oknie skrótów (sekcja „View and history”); komentarz resolvera nie mówi już, że „find” zostaje przy
  przeglądarce.
- Flaky test MM1 (`mindmap-sync.test.ts`, „a quick re-entry…”): przyczyną był `vi.waitFor`, który przy fake timerach
  przesuwa czas o 50 ms na próbę w limicie 1 s czasu rzeczywistego — przy opóźnieniu serwera 1 s i obciążeniu maszyny
  limit mijał. Teraz czas jest przesuwany jawnie (`advanceTimersByTimeAsync(500)` / `(1_000)`) i sprawdzany wprost. Ten
  sam problem miały „a 403 that is not about board access…” (retry po 1 s — padł raz podczas tej pracy) i „a new
  editor waits for every earlier editor…” (opóźnienie 3 s) — poprawione tak samo.
- E2E stack (`e2e/stack/mindmap.spec.ts`): nowe testy „content shortcuts, a Markdown note and the theme are kept after
  reload” (Mod+1 → marker priorytetu na mapie, Mod+L → popover etykiet, Mod+K → popover hiperłącza,
  Mod+Shift+Enter → pole notatki z fokusem, notatka `**bold**` w podglądzie po przeładowaniu, motyw Dark po
  przeładowaniu, Mod+F znajduje etykietę) i „an uploaded image is shown in the topic” (PNG z fixture, widoczny w temacie
  także po przeładowaniu). Węzły Konva markerów i obrazu dostały nazwy (`marker marker-<id>`, `topic-image`) do
  asercji.
- Skróty w prawdziwej przeglądarce: Chromium (Playwright, headless, macOS → `ControlOrMeta` = ⌘) — Mod+1, Mod+L, Mod+K,
  Mod+Shift+Enter i Mod+F docierają do strony i wykonują akcje edytora. Zastrzeżenie: Playwright wysyła klawisze przez
  CDP prosto do renderera, więc nie sprawdza, czy interfejs Chrome przechwyciłby prawdziwe naciśnięcie (np. ⌘1 —
  przełączenie karty) zanim trafi do strony; Firefox i Safari niesprawdzone.
- Dokumentacja: `API.md` (pola treści `UPDATE_TOPIC` / `UPDATE_MAP`, domyślne wartości, `422 ASSET_NOT_USABLE`),
  `DATABASE.md` (nowe kolumny `mind_map_topics` i `mind_maps`), `DOMAIN_MODEL.md` (treść tematu, wygląd mapy,
  inwarianty, wyszukiwanie), addendum ADR-020 (decyzje MM2: linki w notatkach tylko absolutne http/https/mailto,
  obrazy Markdown jako linki, skrót notatki Mod+Shift+Enter, Mod+F, rozwijanie tylko lokalne),
  `IMPLEMENTATION_PLAN.md` (MM2 odhaczone, „Następny krok” → MM3).
- Zależności MM2: `react-markdown` **10.1.0** (web, przypięta; szczegóły w Task 4). Brak innych nowych zależności.
- Odstępstwa: ponad brief — `isFolded`/`searchRevealed` w store, nazwy węzłów Konva do E2E, poprawka dwóch kolejnych
  testów z `vi.waitFor`. Pozostałe drobne (odłożone z review): snapshot read model nie zamienia `NULL` w
  `markers`/`labels` na `[]` (kolumny nullable; API zawsze zapisuje tablice), `{fill:null}` vs `{}` w sprawdzaniu
  no-op, wiszący obraz po usunięciu assetu (UI pokazuje placeholder), czas życia flagi `imageRejected`.
- Zweryfikowano (uruchomione komendy):
  - `pnpm format:check` — OK; `pnpm lint` — 14/14 OK; `pnpm typecheck` — 13/13 OK.
  - `pnpm test --force` ×3 — za każdym razem wszystko zielone: api 243, web 332, mindmap-engine 230, canvas-engine 97,
    contracts 72, api-client 15, ui 7, utils 6.
  - `pnpm build` — 7/7 OK.
  - `pnpm --filter @board/api test:integration` — 12 zestawów / 97 testów OK.
  - Stack E2E (osobny projekt Compose `mm-e2e`, nginx na 8088, stack użytkownika nietknięty):
    `E2E_BASE_URL=http://localhost:8088 pnpm exec playwright test --config playwright.stack.config.ts mindmap` — 8/8
    OK (stack dev, serwer Vite); potem `docker compose -p mm-e2e … down -v`.
- Poprawki po review (runda 1): Escape zamyka wyszukiwanie także z fokusem na jego przyciskach, na mapie i w
  konspekcie (poza polami tekstowymi, edycją tytułu, menu i dialogami); wyczyszczenie zapytania lub brak trafień
  zwija gałąź poprzedniego trafienia; okno skrótów mówi, że Mod+F szuka na mapie (w polach tekstowych zostaje
  wyszukiwanie przeglądarki). `mindmap-sync.test.ts`: każde czekanie na debounce zapisu, opóźnienie serwera lub
  retry przesuwa fake time jawnie, z zapasem za granicą (`SAVE_DEBOUNCE_MS + 1`, opóźnienie + 1,
  `RETRY_DELAYS_MS[0] + 1`, `PERSIST_DEBOUNCE_MS + 1`; stałe wyeksportowane z kodu); runda 2: `vi.waitFor` usunięty z pliku —
  prawdziwą asynchroniczność (fake IndexedDB na `setImmediate`, locki) czeka helper `eventually`, który nie przesuwa
  fake time i jest ograniczony liczbą tur, nie zegarem; wszystkie `advanceTimersByTimeAsync(500)` → `PAST_DEBOUNCE`. Zweryfikowano: `pnpm format:check`, `pnpm lint`,
  `pnpm typecheck` OK; `pnpm --filter @board/web test` 41 plików / 335 testów; `pnpm test --force` ×3 — wszystko
  zielone (web 335, api 243, mindmap-engine 230, canvas-engine 97, contracts 72, api-client 15, ui 7, utils 6).

## MM2 – poprawki po końcowym review gałęzi (2026-12-02)

- Kolejka offline zapisana przez edytor MM1 (tematy bez `note`/`markers`/`labels`/`hyperlink`/`image`/`style`,
  ustawienia bez `theme`/`branchColoring`/`lineStyle`) wywracała edytor MM2 po przejęciu. `OfflineQueue.adoptable`
  normalizuje wpisy (`normaliseQueueEntry`: domyślna treść tematu i `DEFAULT_MAP_APPEARANCE`); dodatkowo
  `contentChanges` pomija pola brakujące w bieżącym stanie (nie powstaje `UPDATE_TOPIC {changes:{}}`). `DB_VERSION`
  bez zmian. Testy: `offline-queue.test.ts` (normalizacja), `mindmap-sync.test.ts` (przejęcie wpisu w kształcie MM1
  wysyła tylko zmianę tytułu i układu), `topic-content.test.ts`.
- Read model snapshotu: `markers ?? []`, `labels ?? []` jak w `topicFromRow`. Test integracyjny ustawia `NULL` w obu
  kolumnach i czyta snapshot — przechodzi także bez poprawki (Prisma 7 zwraca `[]` dla listy `NULL`), więc poprawka
  jest defensywna; test zostaje jako zabezpieczenie.
- `NoteEditor`: zmiana notatki z zewnątrz (zdalna, undo) zastępuje szkic tylko, gdy szkic równa się ostatniej
  zsynchronizowanej wartości; w przeciwnym razie szkic zostaje i pojawia się podpowiedź „This note was changed
  elsewhere.” (znika po zatwierdzeniu szkicu).
- Popovery etykiet i hiperłącza: poprawny niedokończony szkic trafia do swojego tematu, gdy popover znika (zmiana
  zaznaczenia, kliknięcie poza, przycisk zamknięcia) — spójnie z poprawką z Task 5. Niepoprawne szkice (duplikat
  etykiety, adres nie-http(s), za długi) są cicho odrzucane; puste pole hiperłącza nie usuwa linku (to wymaga Save lub
  „Remove link”). Escape odrzuca szkic (`PanelPopover.onCancel`). Re-review: nietknięte pole hiperłącza (szkic równy
  wartości z chwili otwarcia) niczego nie zapisuje, więc nie cofa linku zmienionego lub usuniętego w międzyczasie przez
  kogoś innego.
- Benchmark `computeMapLayout` (web; `buildTree`, `branchIndexOf`, klucze pomiarów, układ) na 2 000 tematach: średnio
  ≈ 5,4 ms na edycję (rozgrzewka 5, średnia z 20, pomijany przy `CI_SLOW`), limit 16 ms — optymalizacja niepotrzebna.
- Addendum ADR-020: domena mindmaps importuje typy (`import type`) z `@board/contracts` i dlaczego; normalizacja
  kolejek MM1.
- Odłożone (świadomie, do osobnych zadań):
  - `422 ASSET_NOT_USABLE` odrzuca razem z obrazem edycje treści wysłane w tej samej paczce (cofają się).
  - Nieudane wczytanie obrazu jest zapamiętywane na czas sesji (bez ponawiania do przeładowania strony).
  - Osierocone assety `READY` (obraz usunięty z tematu) zostają do czasu zadania GC assetów.
  - Ręczne sprawdzenie w prawdziwych przeglądarkach skrótów Mod+1..9 / Mod+L / Mod+K — ⌘1..9 może w części
    przeglądarek przełączać karty, zanim zdarzenie trafi do strony.
- Zweryfikowano: `pnpm format:check`, `pnpm lint` (14/14), `pnpm typecheck` (13/13) OK; `pnpm test --force` — web 344,
  api 243, mindmap-engine 230, canvas-engine 97, contracts 72, api-client 15, ui 7, utils 6; `pnpm build` 7/7;
  `pnpm --filter @board/api test:integration` 12 zestawów / 98 testów; stack E2E (`mm-e2e`, port 8088) 8/8, potem
  `down -v`.

## Faza 8c MM2b – Mapy myśli: style — ukończone (2026-12-03)

Projekt: `docs/superpowers/specs/2026-12-03-mind-map-styles-design.md`, plan
`docs/superpowers/plans/2026-12-03-mind-maps-mm2b-styles.md`, gałąź `feat/mind-map-styles` (od `main` @ `a4fc424`,
równolegle z MM3 na `feat/mind-maps`). Decyzje: addendum „MM2b – styles” w ADR-020.

Co się zmieniło:

- Kontrakty (`81308a8`): 7 nowych motywów (`pastel`, `midnight`, `graphite`, `forest`, `ocean`, `sunset`,
  `contrast`), kolorowanie `MONO` / `LEVEL` / `RAINBOW_FILL`, kształty `DIAMOND` / `HEXAGON` / `CAPSULE` /
  `PARALLELOGRAM` / `CLOUD`, nowe ustawienia mapy (`spacing`, `lineWidth`, `taperedBranches`, `fontFamily`,
  `backgroundPattern`, wszystkie z domyślnymi wartościami) i pola stylu tematu (`borderWidth` 0–8, `borderStyle`,
  `textAlign`, `underline`, `strikethrough`, `lineColor`, `lineWidth` 0,5–12 co 0,5). Nazwy enumów:
  `TopicBorderStyleSchema` / `TopicTextAlignSchema` (`BorderStyleSchema` / `TextAlignSchema` zajęte przez canvas).
- `@board/mindmap-engine` (`2477640`): 12 motywów z `accent`, `patternColor` i `borderWidth` (stare motywy: 1,5 px),
  `resolveTopicStyle` z obiektem wejściowym (tryby kolorowania, dziedziczenie nadpisań linii), `spacingLayoutOptions`,
  `LINE_WIDTH_SCALE`, `readableTextOn`, `taperedOutline`; testy kontrastu dla wszystkich motywów (`contrast` ≥ 7 : 1).
- API (`89e74e3`): migracja `20261203095749_mindmap_styles` (5 kolumn w `mind_maps` z domyślnymi wartościami), domena,
  repozytoria, read model i dziennik; pola stylu tematu w istniejącym JSON `style` (bez migracji).
- Web — model (`a3502d2`): `MapAppearance` z nowymi ustawieniami, historia, normalizacja kolejki offline, czcionki
  systemowe (`FONT_STACKS`), `topic-shapes.ts` (`shapeBox` / `shapeOutline`, treść zawsze wewnątrz obrysu).
- Web — rysowanie (`3c9f610`, `5ec7806`): nowe kształty, grubość i styl obramowania, wyrównanie i dekoracje tekstu,
  zwężające się gałęzie od widocznego korzenia, wzór tła (CSS na kontenerze, przesuwa się i skaluje z mapą).
- Web — panel Format (`c8625ea`, `4736073`): wybór motywu z podglądami (12), kolorowanie gałęzi, grubość linii i
  odstępy (przełączniki segmentowe), zwężające się gałęzie, czcionka, wzór tła; w temacie nowe kształty, paleta kolorów
  (tęcza motywu + neutralne), podkreślenie / przekreślenie, grubość i styl obramowania, wyrównanie, kolor i grubość
  linii gałęzi z „Reset”. Każda zmiana to jeden krok undo.
- E2E (`8d080bb`): nowy test `e2e/stack/mindmap.spec.ts` „map style options and a topic shape are kept after reload”
  (motyw Ocean, odstępy Spacious, zwężające się gałęzie, wzór Dots, kształt HEXAGON tematu; po przeładowaniu sprawdza
  `aria-pressed`, wartości selectów i checkbox). Przy okazji poprawka znaleziona na zrzutach ekranu: przełącznik
  „Spacing” (Compact / Normal / Spacious) wychodził poza panel — grupa segmentowa ma teraz `w-44` zamiast `w-40`.
- Dokumentacja: addendum ADR-020, `API.md` (lista kształtów), `DATABASE.md` (nowe kolumny `mind_maps`),
  `IMPLEMENTATION_PLAN.md` (MM2b odhaczone), plan MM2b (zadania odhaczone). Spec MM2b sformatowany Prettierem (tabele
  — bez zmian treści; wcześniej `pnpm format:check` go odrzucał).
- Brak nowych zależności.

Weryfikacja (uruchomione w worktree `feat/mind-map-styles`):

| Sprawdzenie                                                                                                         | Wynik                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`                                                                                                 | Pliki w repozytorium OK (`prettier --check $(git ls-files)`); lokalnie zgłasza tylko git-ignorowane notatki `.superpowers/` |
| `pnpm lint`, `pnpm typecheck`, `pnpm build`                                                                         | OK — 14/14, 13/13, 7/7                                                                                                      |
| `pnpm test`                                                                                                         | OK — web 399, mindmap-engine 305, api 245, canvas-engine 97, contracts 75, api-client 15, ui 7, utils 6                     |
| `pnpm test:integration`                                                                                             | OK — 12 zestawów / 99 testów                                                                                                |
| Playwright full-stack (`playwright test --config playwright.stack.config.ts`, `E2E_BASE_URL=http://localhost:8089`) | OK — `mindmap` 9/9 (w tym nowy test); nowy test `--repeat-each=3`: 3/3; cały zestaw stack 51/51                             |

Stack do E2E jako osobny projekt Compose `mm-styles-e2e` (`docker compose -p mm-styles-e2e -f docker-compose.yml -f
docker-compose.dev.yml -f <tymczasowy override> up --build --renew-anon-volumes -d --wait`): nginx na
`127.0.0.1:8089`, bez publikowania portów Postgresa / Redisa / MinIO / API, `WEB_URL` i `S3_PUBLIC_ENDPOINT` na
`http://localhost:8089`, osobne tagi obrazów (`mm-styles-e2e/*`); stack użytkownika (`board`, port 80) i `mm-e2e`
nietknięte. Po testach `down -v` tylko tego projektu. Zrzuty ekranu (motywy Default / Ocean / Midnight / Pastel / High
contrast / Graphite, wszystkie nowe kształty, zwężające się gałęzie, kropki i siatka, kolorowanie, czcionki) obejrzane
ręcznie — poza przełącznikiem „Spacing” (poprawione) bez błędów rysowania.

Odstępstwa od planu / specyfikacji:

- Nazwy enumów `TopicBorderStyleSchema` / `TopicTextAlignSchema` zamiast `BorderStyleSchema` / `TextAlignSchema`
  (kolizja z canvasem).
- Grubość / styl obramowania i wyrównanie można wyczyścić tylko przez „Reset style” (kontrakt nie ma dla nich `null`).
- Ponad plan: poprawka szerokości przełącznika segmentowego w panelu (wyżej).
- Uwagi z obserwacji (nie poprawiane): uchwyt „+” dodawania dziecka nachodzi na wierzchołek rombu / sześciokąta i róg
  równoległoboku (stoi przy krawędzi prostokąta tematu); linie motywu Pastel są bardzo jasne na tle (znane, odłożone
  do końcowego review); w skrypcie zrzutów szybkie kliknięcie innego tematu tuż po poprzednim kliknięciu (w oknie
  podwójnego kliknięcia) zaczynało edycję tytułu zamiast samego zaznaczenia — niezwiązane ze stylami, niezbadane.
- Drobne uwagi z review zadań 2–6 odłożone do końcowego review gałęzi (lista w notatkach SDD).
- Poprawki po końcowym review gałęzi: kolory linii / tęczy / akcentu nowych motywów mają kontrast ≥ 3 : 1 z tłem
  (WCAG 1.4.11, nowy test; Pastel wyraźnie ciemniejszy, pojedyncze kolory w Forest / Ocean / Sunset), dla korzenia
  panel nie pokazuje „Line colour” / „Line width”, wyrównanie `LEFT` / `RIGHT` działa też dla jednowierszowych tytułów
  w szerszym temacie (wiersz tytułu na całą szerokość treści, edytor tytułu tak samo), romb / sześciokąt /
  równoległobok łapią kliknięcia w całym prostokącie, zwężające się gałęzie są odcinane po obrysie, minimum 2 px
  podkreślenia `UNDERLINE` tylko bez własnej grubości obramowania, posortowane importy enumów w kontraktach.

**Następny krok:** MM3 — struktura: relacje, granice, podsumowania, tematy swobodne.

## Faza 8c MM3 – Mapy myśli: struktura — ukończone (2026-12-03)

Projekt: `docs/superpowers/specs/2026-12-02-mind-maps-design.md` (część MM3), plan
`docs/superpowers/plans/2026-12-02-mind-maps-mm3-structure.md` (zadania odhaczone), gałąź `feat/mind-maps`. Decyzje:
addendum „MM3 – structure” w ADR-020.

Co się zmieniło:

- Kontrakty (`c23fc31`, `0782a4a`): `Relationship` (etykieta ≤ 200, dwa przesunięcia punktów kontrolnych, groty
  `NONE` / `ARROW`), zakresy `Boundary` (tytuł ≤ 200) i `Summary` (`topicId`) z `memberIds` (1–500, unikalne), pola
  tematu `summaryId` i `floatingPosition`; operacje `ADD/UPDATE/DELETE/RESTORE_RELATIONSHIP`, `_BOUNDARY`,
  `_SUMMARY`; `MOVE_TOPIC` z `parentId: null` odpina temat; konflikty jako unia rozróżniana po `target`.
- API (`92d6076`, `1cbaf2e`, `b9d3d2d`): migracja `20261203095535_mindmap_structure` (tabele
  `mind_map_relationships`, `mind_map_ranges`, kolumny `summary_id`, `floating_x`, `floating_y` w `mind_map_topics`),
  agregaty `Relationship` i `TopicRange`, normalizacja zakresów do najdłuższego ciągłego fragmentu żywych dzieci
  (`RANGE_NORMALISED`), kaskady przy usuwaniu / przywracaniu tematów, `RELATIONSHIP_DROPPED`, limit 1 000 relacji.
  Handler podzielony na współpracowników (`batch-state`, `batch-loader`, operacje tematów / relacji / zakresów,
  `batch-conflicts`); `Topic.move` → `attach`.
- `@board/mindmap-engine` (`a28331b`, `b0863db`, `cd5b674`): `buildTree` z zakresami i relacjami, układ poddrzew
  swobodnych, obrysy granic (zagnieżdżone obejmują wewnętrzne), klamry podsumowań z tematem podsumowania (rezerwuje
  miejsce), krzywe relacji (koniec ukryty przez zwinięcie → przerywana linia do najbliższego widocznego przodka),
  `addBoundary` / `addSummary`, `detach` / `attach`, `addFloating` / `moveFloating`, nawigacja do tematu
  podsumowania i między tematami swobodnymi.
- Web — synchronizacja i store (`cf24d8b`, `606f850`, `a113f36`, `96110b6`): relacje / granice / podsumowania w store,
  historii undo, diffie paczek i kolejce offline; `StateReconciler` wydzielony z `MindMapSync`; odzyskiwanie po
  `*_EXISTS`; nowy temat swobodny = `ADD_TOPIC` + `MOVE_TOPIC` w jednej paczce.
- Web — rysowanie (`f77e60e`, `ecf7065`): warstwy `boundary-layer` (pod wszystkim), `summary-layer` (z liniami
  gałęzi), `relationship-layer` (nad liniami gałęzi, pod tematami), osobne zaznaczenie struktury
  (`structureSelection`), konspekt z tematami podsumowań po ostatnim członku (`Σ`) i sekcją „Floating topics”.
- Web — interakcja (`1783a35`, `fbbee7a`): narzędzie relacji (Mod+R lub przycisk; kliknięcie tematu tworzy relację,
  Esc / kliknięcie obok anuluje), uchwyty punktów kontrolnych, edycja etykiety relacji i tytułu granicy podwójnym
  kliknięciem, Delete / Backspace usuwa zaznaczoną relację lub granicę, granica Mod+Shift+B, podsumowanie Mod+] (od razu
  edycja tematu podsumowania), pasek narzędzi na dole mapy (`Relationship`, `Boundary`, `Summary`), wpisy w menu
  kontekstowym, podwójne kliknięcie pustego płótna tworzy temat swobodny, przeciągnięcie tematu > 80 px od każdego
  tematu odpina go (`Detach as floating topic`), upuszczenie tematu swobodnego na temat przypina go. Tylko do odczytu:
  widać wszystko, zaznaczanie działa, zmiany nie.
- E2E stack (`98d82c3`, `e2e/stack/mindmap.spec.ts`), 4 nowe testy: relacja Goal → Budget przez Mod+R, etykieta
  podwójnym kliknięciem na krzywej, po przeładowaniu nadal jest (Konva + snapshot API); granica nad dwoma rodzeństwem
  (Mod+Shift+B), przeciągnięcie jednego na korzeń — granica obejmuje już tylko drugi temat (prostokąty Konva,
  `memberIds` na serwerze, także po przeładowaniu); podsumowanie (Mod+]) z tematem „Total” i jego dzieckiem „Detail”
  (konspekt `Σ Total`, snapshot, po przeładowaniu); podwójne kliknięcie pustego płótna tworzy temat swobodny (grupa
  „Floating topics” w konspekcie), przeciągnięty na korzeń staje się jego dzieckiem (także po przeładowaniu).
- Poprawka znaleziona przez E2E: uchwyty punktów kontrolnych zaznaczonej relacji między bliskimi tematami zasłaniają
  środek krzywej, gdzie leży etykieta — pustej etykiety nie dało się otworzyć podwójnym kliknięciem (trafiało w uchwyt).
  Podwójne kliknięcie uchwytu otwiera teraz edytor etykiety jego relacji (`use-map-pointer.ts`); test
  `map-interaction.test.tsx` (RED przed poprawką: `editing` = `null`). Test E2E klika punkt krzywej, który sama krzywa
  przyjmuje (sprawdzone `stage.getIntersection`), a osobny tymczasowy przebieg potwierdził poprawkę w przeglądarce.
- Zrzuty ekranu (motyw Default i Dark: granica z tytułem i edytorem tytułu, podsumowanie, temat swobodny w edycji,
  narzędzie relacji, relacja z etykietą i uchwytami, podgląd odpinania, konspekt) obejrzane ręcznie — poza powyższym
  bez błędów rysowania.
- Dokumentacja: `API.md` (operacje MM3 — z zadania 2), `DATABASE.md` (nowe tabele i kolumny), `DOMAIN_MODEL.md`
  (struktura po stronie klienta, kolejność paczek), addendum ADR-020, `IMPLEMENTATION_PLAN.md` (MM3 odhaczone,
  „Następny krok” → MM4).
- Brak nowych zależności.

Weryfikacja (uruchomione w worktree `feat/mind-maps`, na `98d82c3` + dokumentacja):

| Sprawdzenie                                                                                                         | Wynik                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`                                                                                                 | Pliki w repozytorium OK (`prettier --check` na `git ls-files`); `pnpm format:check` zgłasza tylko 5 git-ignorowanych notatek `.superpowers/sdd/…` |
| `pnpm lint`, `pnpm typecheck`                                                                                       | OK — 14/14, 13/13                                                                                                                                 |
| `pnpm test --force`                                                                                                 | OK — web 545, mindmap-engine 391, api 272, canvas-engine 97, contracts 86, api-client 15, ui 7, utils 6                                           |
| `pnpm build --force`                                                                                                | OK — 7/7                                                                                                                                          |
| `pnpm test:integration`                                                                                             | OK — 12 zestawów / 101 testów                                                                                                                     |
| Playwright full-stack (`playwright test --config playwright.stack.config.ts`, `E2E_BASE_URL=http://localhost:8088`) | OK — `mindmap` 13/13 (w tym 4 nowe); nowe testy `--repeat-each=3`: 12/12; cały zestaw stack 55/55                                                 |

Stack do E2E jako osobny projekt Compose `mm-e2e` (`docker compose -p mm-e2e -f docker-compose.yml -f
docker-compose.dev.yml -f <tymczasowy override poza repozytorium> up --build --renew-anon-volumes -d --wait`): nginx na
`127.0.0.1:8088`, bez publikowania portów Postgresa / Redisa / MinIO / API, `WEB_URL` i `S3_PUBLIC_ENDPOINT` na
`http://localhost:8088`, osobne tagi obrazów (`mm-e2e/*`); stack użytkownika (`board`, port 80) nietknięty. Po testach
`down -v` tylko projektu `mm-e2e`.

Decyzje (rulingi) w trakcie MM3 odbiegające od planu / specyfikacji:

- S1: zakres jako jawna lista `memberIds` normalizowana do najdłuższego ciągłego fragmentu (spec: pierwszy / ostatni
  id dziecka); jedna tabela `mind_map_ranges` zamiast `mind_map_boundaries` / `mind_map_summaries`.
- S2: klient nie wysyła `ADD/DELETE/RESTORE_TOPIC` dla tematu podsumowania, którego podsumowanie jest dodawane /
  usuwane / przywracane w tej samej paczce (robi to serwer).
- S3: `ADD_TOPIC` to zmiana struktury rodzica — zakresy rodzica są normalizowane (zmienione przez S12 po końcowym
  review: wstawiony temat dołącza do zakresu, patrz niżej).
- S4 / S6: `RESTORE_TOPIC` tematu podsumowania przywraca też podsumowanie; temat podsumowania nigdy nie jest
  podpinany gdzie indziej — gdy rodzic nie żyje, oba zostają usunięte, wynik to `RANGE_NORMALISED` z usuniętymi
  obiektami (klient cofa optymistyczne przywrócenie).
- S5: handler operacji podzielony na współpracowników w warstwie `application/` (zachowanie bez zmian).
- S7: temat podsumowania osiągalny z klawiatury także wtedy, gdy ostatni członek ma dzieci (wyjście „na zewnątrz” z
  końca łańcucha ostatniego potomka lub ze zwiniętego ostatniego członka).
- S8: brak granic / podsumowań przez obie strony korzenia układu `MAP` (zaznaczenie po obu stronach nic nie tworzy;
  dane z serwera rysowane po pierwszej stronie).
- S9 → S10: plan zakładał kolejność paczki bez wyjątków; zostaje kolejność planu, ale `ADD` zakresu, którego rodzic
  zyskuje / traci / zmienia kolejność dzieci przez `MOVE_TOPIC` w tej samej paczce, czeka na następną paczkę
  (wstrzymane podsumowanie wstrzymuje ruchy i relacje wymagające jego tematu) — kosztem jednej dodatkowej rundy.
- S11: zadanie 5 podzielone na 5a (rysowanie, konspekt), 5b (interakcja), 5c (E2E, dokumentacja, pełne sprawdzenie).
- M0 (z MM2): istniejące nazwy w kodzie wygrywają z nazwami z planu (`Topic.move` → `attach`, `structureSelection`
  osobno od zaznaczenia tematów, `treeExtrasOf`, `structure-commands.ts`, `structure-tool-store.ts`).
- Ponad plan: przesunięcie tematu swobodnego upuszczeniem na wolne miejsce (ta sama reguła 80 px); po usunięciu
  relacji / granicy zaznaczany jest temat źródłowy / pierwszy członek; podwójne kliknięcie uchwytu relacji edytuje
  etykietę (poprawka z E2E). Bez „Edit label” w menu kontekstowym (Radix oddaje fokus i od razu zatwierdzałby pole) i
  bez podglądu linii przy wyborze celu relacji (kursor krzyżyk i podpowiedź).
- Skróty Mod+R, Mod+Shift+B, Mod+] sprawdzone w Chromium (Playwright, headless, macOS → ⌘): docierają do strony i
  wykonują akcje edytora (strona się nie przeładowała). Zastrzeżenie jak w MM2: Playwright wysyła klawisze przez CDP
  prosto do renderera, więc nie sprawdza, czy interfejs przeglądarki przechwyciłby prawdziwe naciśnięcie; Firefox i
  Safari niesprawdzone.

Znane ograniczenia (widoczne dla użytkownika):

- Mod+] jest nieosiągalny na układach, gdzie `]` wymaga AltGr (niemiecki: AltGr+9) — podsumowanie zostaje w pasku
  narzędzi i menu kontekstowym.
- `ADD` zakresu nad dziećmi przeniesionymi w tej samej paczce czeka na następną paczkę (S10) — granica / podsumowanie
  pojawia się na serwerze chwilę później (jedna dodatkowa runda).
- Granice nie zajmują miejsca w układzie: tytuł granicy nachodzi na górną krawędź pierwszego tematu, klamra
  podsumowania stoi tuż przy prawej krawędzi granicy nad tymi samymi tematami, sąsiednie granice nachodzą na siebie o
  ok. 4 px (obserwacje ze zrzutów, niepoprawiane).
- Zaznaczenie relacji / granicy nie trafia do historii undo (undo usunięcia przywraca obiekt bez zaznaczenia);
  zaznaczenie struktury zostaje po przełączeniu do konspektu, gdzie Delete usunęłoby niewidoczny tam obiekt.
- Przesunięcia uchwytów relacji do zwiniętego końca liczą się względem widocznego przodka.

Odłożone (technicznie, do końcowego review gałęzi): `use-map-pointer.ts` 409 linii i `mindmap-store.ts` 814 linii
(kandydaci do podziału), `TopicNode.summaryId` / `floatingPosition` w silniku nadal opcjonalne (48 błędów typów w
testach przy zmianie), brak indeksu dla wyszukiwania relacji po końcu (`from_topic_id` / `to_topic_id`),
`pointercancel` przy przeciąganiu tematu / panoramowaniu traktowany jak puszczenie (wcześniejsze zachowanie), pozostałe
drobne uwagi z review zadań 1–5 w notatkach SDD.

## MM3 – poprawki po końcowym review gałęzi (2026-12-03)

Review `2a2cf25..84cca3c`; wszystkie uwagi poprawione (TDD: najpierw test z błędem asercji, potem poprawka).

- **S12 (zmienia S3):** temat, który w operacji _staje się_ dzieckiem rodzica zakresu (`ADD_TOPIC`, wstawienie
  rodzica, `MOVE_TOPIC` z innego rodzica lub z tematów swobodnych, `RESTORE_TOPIC`) i leży ściśle między dwoma
  członkami, dołącza do zakresu przed regułą najdłuższego ciągłego fragmentu. Enter na członku nie zmniejsza już
  granicy / podsumowania (`[c1,c2,c3,c4]` + Enter na `c1` → `[c1,nowy,c2,c3,c4]`; wstawienie rodzica na `c2` →
  `[c1,P,c3,c4]`). Zmiana kolejności istniejących dzieci i wyjście członków (przeniesienie, usunięcie) — bez zmian
  (najdłuższy fragment). Jedna funkcja o tym samym kształcie na serwerze (`range-rules.ts`), w kliencie
  (`model/structure.ts`: `settleStructure`, przewidywanie w `batch-builder.ts`) i w fałszywym serwerze testów:
  `normalizeRange(members, children, newcomers)`; „nowi” to dzieci, które nie były żywymi dziećmi tego rodzica przed
  paczką / edycją (serwer: stan zapisany, klient: stan przed edycją lub potwierdzony stan serwera).
- Temat swobodny można przesunąć o dowolną odległość: przy przesuwaniu tematu swobodnego jego własne poddrzewo nie
  liczy się do reguły 80 px (dla odpinania tematu przypiętego bez zmian). Upuszczenie w tym samym miejscu nic nie
  zmienia (`moveFloating` zwraca `null`).
- `RESTORE_BOUNDARY` / `RESTORE_SUMMARY` pod usuniętym rodzicem niczego nie przywraca (jak `RESTORE_TOPIC` tematu
  podsumowania): zakres i temat podsumowania wracają bez zmian z `RANGE_NORMALISED`, bez rezerwowania miejsca w
  limicie tematów (wcześniej mógł odrzucić paczkę przy pełnej mapie). Fałszywy serwer testów robi to samo.
- E2E: odczyty stanu serwera po `saved` w testach MM3 w `expect(...).toPass()`; test granicy sprawdza też Enter w
  środku granicy (nowy temat dołącza).
- Dokumentacja: addendum ADR-020 (reguła zakresu z S12, kolejność paczki zgodna z `batch-builder.ts`, przesuwanie
  tematów swobodnych), `DOMAIN_MODEL.md` (reguła zakresu; wstrzymany `ADD` zakresu — serwer normalizuje przy dodaniu,
  przed ruchami paczki), `API.md`, `DATABASE.md`, plan MM3 (adnotacja S12 do Global Constraints).

Weryfikacja (worktree `feat/mind-maps`):

| Sprawdzenie                                                                                      | Wynik                                                                                                   |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| `prettier --check` na `git ls-files`                                                             | OK                                                                                                      |
| `pnpm lint`, `pnpm typecheck`                                                                    | OK — 14/14, 13/13                                                                                       |
| `pnpm test --force`                                                                              | OK — web 552, mindmap-engine 392, api 281, canvas-engine 97, contracts 86, api-client 15, ui 7, utils 6 |
| `pnpm build --force`                                                                             | OK — 7/7                                                                                                |
| `pnpm test:integration`                                                                          | OK — 12 zestawów / 101 testów                                                                           |
| Playwright full-stack `mindmap` (`E2E_BASE_URL=http://localhost:8088`, projekt Compose `mm-e2e`) | OK — 13/13; testy MM3 `--repeat-each=3`: 12/12; potem `down -v` tylko `mm-e2e`                          |

Znane ograniczenie z S12 (temat wstawiony jako rodzic _pierwszego lub ostatniego_ członka wypadał z zakresu)
poprawione przez S12b / S12c (niżej).

### S12b / S12c – wstawienie rodzica i jego cofnięcie (2026-12-03)

- **S12b:** nowy temat, który jest teraz rodzicem członka (wstawienie rodzica), zajmuje miejsce tego członka także na
  początku, na końcu i w zakresie jednego członka: `[c1,c2,c3]` + rodzic P na `c1` → `[P,c2,c3]`, na `c3` →
  `[c1,c2,P]`; `[c2]` → `[P]` (granica zostaje); podsumowanie `[c2]` → `[P]`, temat podsumowania z poddrzewem zostaje.
- **S12c:** nowy temat, którego rodzic przed paczką / edycją był członkiem (przed paczką lub teraz), a ten członek nie
  jest już dzieckiem rodzica zakresu (usunięty albo przeniesiony), zajmuje jego miejsce (cofnięcie wstawienia rodzica).
  Bez tego cofnięcie gubiło członka zależnie od kolejności id P i członka (ten sam `orderKey`), bo `UPDATE_BOUNDARY`
  szło przed `DELETE_TOPIC` P. Teraz klient wysyła przy cofnięciu tylko `MOVE_TOPIC` + `DELETE_TOPIC`, a serwer
  przywraca dokładnie poprzednią listę; jawne `UPDATE_BOUNDARY` przed usunięciem też daje ten sam wynik
  (`membersBefore` = członkowie zapisani przed paczką).
- Ta sama funkcja i sygnatura na serwerze i w kliencie:
  `normalizeRange(members, children, newcomers, { parentOf, parentBefore, membersBefore })` — serwer (`range-rules.ts`, `range-operations.ts`: stan roboczy, stan zapisany,
  zakres zapisany), `settleStructure` (szkic, stan przed edycją), przewidywanie w `batch-builder.ts` (stan lokalny,
  potwierdzony stan serwera), fałszywy serwer testów (stan roboczy, stan przed paczką).
- Testy: domena (S12b ×4, S12c ×4), handler (pierwszy / ostatni / jedyny członek, oba porządki id, cofnięcie jako
  `MOVE`+`DELETE` i jako `MOVE`+`UPDATE_BOUNDARY`+`DELETE`, ponowienie; podsumowanie z poddrzewem tematu
  podsumowania), integracja (pierwszy członek i cofnięcie przez HTTP + PostgreSQL), store (poprawiony test
  „członek wychodzący na końcu” → `[c1,p]`, S12b, S12c), sync (pierwszy / ostatni / jedyny członek × oba porządki id,
  cofnięcie i ponowienie; podsumowanie jednego członka).
- Dokumentacja: ADR-020 (nowy pierwszy krok reguły zakresu, sygnatura, poprawione zawinięcie fragmentu kodu), `DOMAIN_MODEL.md`.

Weryfikacja (worktree `feat/mind-maps`):

| Sprawdzenie                                                                                      | Wynik                                                                                                   |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| `prettier --check --ignore-unknown` na `git ls-files`                                            | OK                                                                                                      |
| `pnpm lint`, `pnpm typecheck`                                                                    | OK — 14/14, 13/13                                                                                       |
| `pnpm test --force`                                                                              | OK — web 562, mindmap-engine 392, api 296, canvas-engine 97, contracts 86, api-client 15, ui 7, utils 6 |
| `pnpm build --force`                                                                             | OK — 7/7                                                                                                |
| `pnpm test:integration --force`                                                                  | OK — 12 zestawów / 102 testy                                                                            |
| Playwright full-stack `mindmap` (`E2E_BASE_URL=http://localhost:8088`, projekt Compose `mm-e2e`) | OK — 13/13; potem `down -v` tylko `mm-e2e`, stack użytkownika (`board`, port 80) nietknięty             |

**Następny krok:** MM4 — widoki i wymiana: fokus na gałęzi, tryb zen, eksport PNG i Markdown, wklejanie wciętego
tekstu / list Markdown, duplikowanie z treścią, kopiowanie gałęzi między mapami.

## Faza 8c MM4 – Mapy myśli: widoki i wymiana — ukończone (2026-12-03); Faza 8c ukończona

Projekt: `docs/superpowers/specs/2026-12-02-mind-maps-design.md` (część MM4), plan
`docs/superpowers/plans/2026-12-02-mind-maps-mm4-views-exchange.md` (zadania odhaczone), gałąź `feat/mind-maps`.
Decyzje: addendum „MM4 – views and exchange” w ADR-020.

Co się zmieniło:

- `@board/mindmap-engine` (`09a300e`, `36e073d`, `f3b732a`): `exportMarkdown` (poziomy 0–2 jako `#`/`##`/`###`, głębiej
  listy, notatki jako cytaty, etykiety jako `code`, hiperłącza jako linki, `Σ` dla tematów podsumowania, sekcja
  `## Floating topics`, opcja pominięcia zwiniętych gałęzi), `importOutline` (nagłówki, listy `- * + •` i numerowane,
  wcięcia spacjami / tabami, cytaty → notatka, link całego tytułu → hiperłącze, końcowe `code` → etykiety), schowek
  gałęzi `serializeBranches` / `instantiateBranches` / `importedToEdit` (nowe id, relacje wewnątrz, granice i
  podsumowania, tematy swobodne), `focusedTree`.
- API (`765d81f`): port `BOARD_CONTENT_COPIERS` (`BoardContentCopierRegistry`) w module boards, `CopyMindMapContent`
  rejestrowany przez moduł mindmaps; `DuplicateBoardHandler` kopiuje treść mapy w tej samej transakcji (nowe id,
  korzeń = id kopii, ustawienia mapy, rewizja 1, jeden wpis dziennika `COPY`); endpoint `changes` zwraca
  `operations: []` dla wpisu `COPY`. Bez migracji (kolumna `type` dziennika to `VARCHAR`).
- Web — eksport (`4b8d1c8`): menu `⋯` w pasku (`Export…`), dialog `Export` (PNG / Markdown, cała mapa / zaznaczona
  gałąź, rozdzielczość 1–3×, przezroczyste tło, „Include collapsed branches”), PNG rysowany tymi samymi komponentami
  Konva poza ekranem (limit 8 192 px na bok, obrazy czekają do 10 s, brakujące jako zastępnik), wspólny moduł
  `lib/download.ts` z eksportem tablic.
- Web — schowek (`5604c02`, `bd1accc`): Mod + C / X / V przez zdarzenia `copy` / `cut` / `paste` (JSON typu
  `web application/x-board-mindmap` + Markdown jako `text/plain`), wklejanie tekstu jako konspektu, Mod + D
  (duplikat gałęzi zaraz po temacie), Copy / Cut / Paste / Duplicate w menu kontekstowym (`execCommand('copy')` i
  async Clipboard API), limity (2 000 tematów na wklejenie, limity mapy) i dopasowanie treści do kontraktu z
  komunikatami; każda operacja to jeden krok undo.
- Web — fokus i zen (`dcebd35`, `faf8c1e`): `focusId` / `zen` w `mindmap-store` (poza historią i zapisem), fokus
  Mod + Shift + F (ścieżka okruszków „Focus path”, każdy klikalny), zen Mod + Shift + . (ukrywa pasek, panel boczny,
  narzędzia struktury i okruszki; przycisk `Exit zen` po najechaniu na górną krawędź), Esc wychodzi o jeden poziom,
  konspekt i wyszukiwanie w obrębie fokusu, wpisy w menu `⋯` i kontekstowym; okno skrótów zawiera wszystkie klawisze
  MM1–MM4 (test sprawdza to przez resolver).
- E2E stack (`e2e/stack/mindmap.spec.ts`), 7 nowych testów: wklejenie trzypoziomowego wciętego tekstu (konspekt,
  rodzice na serwerze, jedno undo cofa całość); gałąź z granicą skopiowana Mod + C na jednej mapie i wklejona Mod + V
  na drugiej (granica na serwerze dowodzi, że przeszedł typ JSON, nie tylko Markdown; także po przeładowaniu); obraz
  zostaje przy Mod + D na tej samej mapie, a na innej mapie znika z komunikatem „Images were not copied…”; Mod + X /
  Mod + V, menu kontekstowe Copy / Paste, Mod + D (adres strony bez zmian; konspekt i serwer, po przeładowaniu);
  duplikat mapy z ustawień tablicy (te same tematy, kopia niezależna od oryginału); eksport Markdown (plik
  `Exported map.md` z `# Central Topic`, `## Goal`, `### Step`) i PNG (prawidłowy plik, 2×); fokus na gałęzi
  (okruszki `Plan › Risks`, inne gałęzie nie rysowane, Enter dodaje dziecko), zen (przycisk `Exit zen` przy górnej
  krawędzi), Esc wychodzi z zen, potem z fokusu. Uprawnienia `clipboard-read` / `clipboard-write` nadane kontekstowi;
  kopiowanie i wklejanie idzie prawdziwą ścieżką klawiatury (przeglądarka wywołuje zdarzenia schowka).
- Błędy znalezione w prawdziwej przeglądarce: brak — wszystkie scenariusze przeszły za pierwszym uruchomieniem
  (jedyna poprawka dotyczyła samego testu: po wgraniu obrazu przez panel boczny fokus klawiatury jest na przycisku
  panelu, więc test klika temat przed Mod + C / Mod + D — zachowanie zgodne z MM1, patrz znane ograniczenia).
  Obejrzane ręcznie: wyeksportowany PNG (trzy tematy, linie, tło motywu, bez zaznaczenia), zrzuty fokusu i zen.
- Dokumentacja: addendum MM4 w ADR-020 (port kopiowania treści, wpis `COPY`, obrazy, format schowka, eksport,
  fokus i zen, zmiana klawisza fokusu F6 → Mod + Shift + F, menu `⋯`), `DOMAIN_MODEL.md` (port, MM4), tabela skrótów w
  projekcie (F6 → Mod + Shift + F), `API.md` (notka przy duplikowaniu — z zadania 2), `IMPLEMENTATION_PLAN.md` (MM4
  odhaczone, Faza 8c ukończona, „Następny krok”).
- Brak nowych zależności.

Weryfikacja (uruchomione w worktree `feat/mind-maps`, na `faf8c1e` + E2E i dokumentacja):

| Sprawdzenie                                                                                                         | Wynik                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`                                                                                                 | Pliki w repozytorium OK (`prettier --check --ignore-unknown` na `git ls-files`); `pnpm format:check` zgłasza tylko 12 git-ignorowanych notatek `.superpowers/sdd/…` |
| `pnpm lint`, `pnpm typecheck`                                                                                       | OK — 14/14, 13/13 (web: 0 błędów, 5 wcześniejszych ostrzeżeń)                                                                                                       |
| `pnpm test --force`                                                                                                 | OK — web 672, mindmap-engine 442, api 299, canvas-engine 97, contracts 86, api-client 15, ui 7, utils 6                                                             |
| `pnpm build --force`                                                                                                | OK — 7/7                                                                                                                                                            |
| `pnpm test:integration --force`                                                                                     | OK — 12 zestawów / 106 testów                                                                                                                                       |
| Playwright full-stack (`playwright test --config playwright.stack.config.ts`, `E2E_BASE_URL=http://localhost:8088`) | OK — cały zestaw stack 62/62; `mindmap` 20/20 (w tym 7 nowych); nowe testy `--repeat-each=3`: 21/21                                                                 |

Stack do E2E jako osobny projekt Compose `mm-e2e` (`docker compose -p mm-e2e -f docker-compose.yml -f
docker-compose.dev.yml -f <tymczasowy override poza repozytorium> up --build --renew-anon-volumes -d --wait`): nginx na
`127.0.0.1:8088`, bez publikowania portów Postgresa / Redisa / MinIO / API, `WEB_URL` i `S3_PUBLIC_ENDPOINT` na
`http://localhost:8088`, osobne tagi obrazów (`mm-e2e/*`); stack użytkownika (`board`, port 80) nietknięty. Po testach
`down -v` tylko projektu `mm-e2e`.

Decyzje (rulingi) w trakcie MM4 odbiegające od planu / specyfikacji:

- P1: `exportMarkdown` przyjmuje `collapsed` i `includeCollapsed` (plan: zawsze z zwiniętymi) — wymaga tego opcja
  dialogu „Include collapsed branches”.
- P2: wpis dziennika `COPY` (wygenerowany `operationId`, `clientId` `server-copy`, payload `{ sourceBoardId,
sourceRevision }`, wynik z pustymi tablicami), czytelny dla każdego czytnika dziennika; klienci go nie odtwarzają.
- P3: kolejność Esc: otwarty edytor / wyszukiwanie / dialog / menu → narzędzie relacji → zen → fokus, jeden poziom na
  naciśnięcie.
- P4: skróty sprawdzone tylko w headless Chromium (klawisze docierają do strony i dają się zablokować) i przez analizę
  domyślnych skrótów Firefoksa / Safari — sprawdzenie w prawdziwych przeglądarkach na liście niżej.
- P5: duplikat mapy zachowuje odwołania do assetów tablicy źródłowej (brak portu kopiowania assetów; należy do
  Fazy 9).
- P6 → P6b: wklejenie na tej samej tablicy zachowuje obrazy; na innej tablicy obrazy są pomijane (serwer odrzuca
  obce assety i cofnąłby całą zmianę treści) z komunikatem.
- P7: zadanie 5 podzielone na 5a (fokus, zen, okno skrótów) i 5b (E2E, dokumentacja, pełne sprawdzenie, DoD).
- P8: undo / redo kroku, który niczego nie zmienia w obrębie fokusu, kończy fokus (zmiana staje się widoczna).
- Zmiana klawisza fokusu ze specyfikacji: F6 (pasek adresu przeglądarki) → Mod + Shift + F; zen Mod + Shift + .
  Zapasowy klawisz, gdyby przeglądarka zatrzymała ⇧⌘F: Mod + Shift + , (nie wprowadzony).
- Ponad plan / doprecyzowania: duplikowanie mapy jest dostępne w ustawieniach tablicy (jedyne miejsce z „Duplicate”;
  plan mówił o dashboardzie); wyszukiwanie ograniczone do fokusu; eksport „Entire map” ignoruje fokus, wklejenie bez
  zaznaczenia trafia pod temat fokusu; podsumowania nad korzeniami przy duplikacie tematu swobodnego stają się
  dodatkowymi tematami swobodnymi, granice nad nimi są pomijane z komunikatem; menu `⋯` napisane ręcznie (bez nowej
  zależności).

Znane ograniczenia (widoczne dla użytkownika):

- Obrazy w duplikacie mapy wskazują assety tablicy źródłowej (P5): osoby bez dostępu do źródła widzą zastępnik, a po
  usunięciu źródła obrazy znikają. Wklejenie gałęzi na inną tablicę pomija obrazy (P6b) — trzeba je dodać ponownie.
- Wzór tła (kropki / kratka) nie jest eksportowany do PNG (tylko kolor tła motywu albo przezroczystość).
- Końcowe `code` w zwykłym wklejanym tekście staje się etykietą (np. linia ``Uruchom `npm test` `` → tytuł
  „Uruchom” z etykietą `npm test`).
- W fokusie nie można odpiąć tematu ani utworzyć tematu swobodnego (korzeń mapy nie jest wtedy rozłożony); fokus na
  temacie innym niż korzeń w układzie `MAP` rozkłada dzieci tylko po jednej stronie; relacja z tematu fokusu do tematu
  poza nim nie jest rysowana.
- Duplikat kilku zaznaczonych gałęzi trafia pod rodzica tematu głównego zaznaczenia.
- Gdy fokus klawiatury jest na przycisku (pasek, panel boczny), skróty edytora (w tym Mod + D) nie działają — działają
  tylko Mod + F, fokus, zen i Esc (zachowanie z MM1); w prawdziwej przeglądarce Mod + D otworzy wtedy dodawanie
  zakładki. Kliknięcie mapy oddaje klawiaturę edytorowi.
- Menu `Paste` w drugiej karcie prawdopodobnie dostaje tylko Markdown (async Clipboard API nie widzi typu z
  `DataTransfer`) — granice / relacje / style przechodzą tylko przez Mod + V albo w tej samej karcie.
- Zachowanie schowka i skrótów w Safari i Firefoksie niesprawdzone (patrz lista niżej).

Do sprawdzenia ręcznie (tylko człowiek w prawdziwej przeglądarce; agent miał wyłącznie headless Chromium):

1. ⇧⌘F w Chrome na macOS (menu „Always Show Toolbar in Full Screen”) i w Firefoksie na macOS (pełny ekran): czy
   strona dostaje klawisz i włącza fokus, a przeglądarka nic nie robi. Jeśli nie — zmiana na Mod + Shift + ,.
2. ⇧⌘. w Safari: czy włącza zen.
3. Mod + D na zaznaczonym temacie (Chrome, Firefox, Safari): duplikuje gałąź i nie otwiera okna dodawania zakładki.
4. Safari: Mod + C / Mod + X bez zaznaczonego tekstu na stronie wywołują zdarzenia `copy` / `cut` (temat zostaje
   skopiowany / wycięty).
5. Typ schowka mapy (`web application/x-board-mindmap`) przechodzi między kartami i oknami w Chrome, Firefoksie i
   Safari: skopiuj gałąź z granicą w jednej karcie, wklej Mod + V na mapie w drugiej — granica musi przyjść (inaczej
   przyszedł tylko Markdown).
6. Menu kontekstowe `Paste`: czy i jak przeglądarka pyta o dostęp do schowka (Chrome: monit uprawnień, Safari:
   dymek „Paste”, Firefox: menu „Paste”), i że po odmowie pojawia się komunikat z podpowiedzią klawiszy.
7. Eksport PNG dużej mapy z obrazami: piksele (tekst, zwężające się linie, obrazy, zastępnik brakującego obrazu),
   rozdzielczość 3× z komunikatem o zmniejszeniu.
8. Eksport mapy z ok. 2 000 tematów (PNG i Markdown): czas, pamięć, brak zawieszenia karty.

**Definition of Done (sekcja 39) dla MM4:**

| Punkt                 | Wynik                                                                                                                                                           |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wymagania biznesowe   | ✔ fokus, zen, eksport PNG / Markdown, wklejanie wciętego tekstu, duplikowanie z treścią, kopiowanie gałęzi między mapami; ręczna lista w przeglądarkach otwarta |
| Reguły domenowe       | ✔ kopiowanie treści w domenie / aplikacji API (remapowanie id, spójność referencji), limity wklejania i dopasowanie treści do kontraktu po stronie klienta      |
| Autoryzacja           | ✔ duplikat: dotychczasowe reguły (każdy oprócz gości, kopia należy do wykonującego); wklejenie / wycięcie / duplikat tematu przez endpoint operacji (edytorzy)  |
| Walidacja wejścia     | ✔ wklejana treść przechodzi przez schematy kontraktów przed wysłaniem; serwer waliduje operacje jak dotąd                                                       |
| Obsługa błędów        | ✔ komunikaty przy limitach, obrazach, zablokowanym schowku i nieudanym eksporcie; ✘ błąd renderowania sceny eksportu PNG zawiesza eksport (odłożone, niżej)     |
| Testy jednostkowe     | ✔ silnik, handler kopiowania, store, schowek, eksport, fokus / zen, skróty                                                                                      |
| Testy integracyjne    | ✔ `mindmaps.int-spec.ts`: duplikat z treścią, wpis `COPY` w `changes`; E2E stack 7 nowych                                                                       |
| Dokumentacja API      | ✔ `API.md` (duplikat mapy); kształt odpowiedzi bez zmian (Swagger bez zmian)                                                                                    |
| Migracje              | ✔ niepotrzebne (brak zmian schematu)                                                                                                                            |
| TypeScript            | ✔ `pnpm typecheck` 13/13                                                                                                                                        |
| ESLint                | ✔ `pnpm lint` 14/14 (0 błędów)                                                                                                                                  |
| Docker                | ✔ stack dev zbudowany od zera jako `mm-e2e` i przetestowany E2E                                                                                                 |
| Brak krytycznych TODO | ✔ brak TODO / FIXME / „not implemented” w plikach zmienionych w MM4                                                                                             |
| Dokumentacja          | ✔ ADR-020, `DOMAIN_MODEL.md`, projekt, plan, `IMPLEMENTATION_PLAN.md`, ten wpis                                                                                 |

Odłożone (do końcowego review gałęzi, z notatek SDD): błąd renderowania sceny eksportu PNG zawiesza eksport (brak
error boundary / limitu czasu gotowości); po zamknięciu dialogu `Export` fokus trafia do `body`; zamknięcie dialogu w
trakcie eksportu nadal pobiera plik; menu `⋯` bez zamykania przy utracie fokusu; test równoległego duplikatu i paczki
wymusza tylko kolejność „paczka pierwsza”; sprawdzenie tej samej tablicy przy wklejaniu ufa `boardId` z treści
schowka; zakres częściowo nieosiągalny zostaje przy duplikacie z mniejszą liczbą członków; brak testu jednostkowego
okablowania `DuplicateBoardHandler`.

**Następny krok:** ręczne sprawdzenie listy wyżej, końcowe review gałęzi `feat/mind-maps` i scalenie do `main` (po
zgodzie użytkownika); potem 8.2 (powiadomienia), 8.3 (komentarze i wzmianki), 8b.2 (schematy blokowe).

## MM4 – poprawki po końcowym review gałęzi (2026-12-03)

Review `da2bab8..28b008d`; wszystkie uwagi poprawione (TDD: najpierw test z błędem asercji, potem poprawka).

- **Ruling P9 (obrazy w kopiach w duplikacie mapy).** Wklejenie / Mod + D tematu z obrazem w zduplikowanej mapie
  traciło całą treść kopii (notatka, etykiety, markery, styl): serwer odrzucał `UPDATE_TOPIC` z assetem tablicy
  źródłowej i cała zmiana się cofała. Teraz (a) klient wysyła nowy asset obrazu w osobnym `UPDATE_TOPIC`, po reszcie
  treści (`diffTopic`), więc odmowa kosztuje tylko obraz (komunikat „…this image can't be used on this map.”); zmiana
  szerokości tego samego assetu idzie razem z resztą; (b) serwer przyjmuje asset, który pokazuje już żywy temat tej
  samej mapy (`TopicRepository.liveReferencesImage`, zapytanie po `image->>'assetId'`) — bez nowego dostępu, bo
  odwołanie już jest na tej mapie. Fałszywy serwer testów robi to samo. Sprawdzenie „ta sama tablica” przy wklejaniu
  nadal ufa `boardId` z JSON-a schowka — błędna deklaracja kosztuje teraz najwyżej obraz.
- **Eksport PNG:** błąd renderowania sceny poza ekranem (`createRoot(…, { onUncaughtError })`) albo scena niegotowa w
  `EXPORT_READY_MS` = 10 s odrzuca eksport (dialog pokazuje „The export failed. Try a lower resolution.”), kontener
  jest zawsze usuwany (`finally`).
- Zamknięcie dialogu `Export` oddaje fokus przyciskowi `⋯` (`onCloseAutoFocus`), nie `body`.
- Kopiowanie mapy: rodzeństwo z tym samym `orderKey` (remis rozstrzygany po id, a kopia ma nowe losowe id) dostaje w
  kopii nowe klucze w kolejności źródła (pierwszy zachowuje klucz, kolejne między nim a następnym kluczem); korzeń nie
  jest porządkowany względem tematów swobodnych. Mapa dzieci budowana przez `push` (było O(n²)).
- Transakcja duplikatu ma jawny limit 30 s (`DUPLICATE_TRANSACTION_TIMEOUT_MS`, nowa opcja
  `TransactionManager.run(work, { timeoutMs })`; domyślny limit Prismy to 5 s). **Pomiar:** duplikat mapy z
  10 000 tematów (test integracyjny, Testcontainers na macOS) — 3167 ms przed poprawkami, 2984–3090 ms po (czas
  całego żądania HTTP); blisko domyślnych 5 s, stąd jawny limit.
- Testy: `shape()` w `mindmaps.int-spec.ts` sortuje relacje / granice / podsumowania i porównuje pozycję wśród
  rodzeństwa zamiast surowego `orderKey`; test E2E duplikatu czyta stan serwera przez `expect.poll`.
- Nowa zależność API: `fractional-indexing` 4.0.0 (ta sama wersja co w `@board/mindmap-engine`, ESM ładowany przez
  `require(esm)`, `engines` node ≥ 16).
- Dokumentacja: ADR-020 (P9, wyjątek relacji z tematu fokusu w `focusedTree`, błędy eksportu PNG, klucze i limit
  czasu kopiowania), `API.md` i `DOMAIN_MODEL.md` (reguła obrazu).

Weryfikacja (worktree `feat/mind-maps`):

| Sprawdzenie                                                                                      | Wynik                                                                                                   |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| `prettier --check` na `git ls-files` (+ nowe pliki)                                              | OK                                                                                                      |
| `pnpm lint`, `pnpm typecheck`                                                                    | OK — 14/14, 13/13 (web: 0 błędów, 5 wcześniejszych ostrzeżeń)                                           |
| `pnpm test --force`                                                                              | OK — web 677, mindmap-engine 442, api 303, canvas-engine 97, contracts 86, api-client 15, ui 7, utils 6 |
| `pnpm build --force`                                                                             | OK — 7/7                                                                                                |
| `pnpm test:integration --force`                                                                  | OK — 12 zestawów / 108 testów                                                                           |
| Playwright full-stack `mindmap` (`E2E_BASE_URL=http://localhost:8088`, projekt Compose `mm-e2e`) | OK — 20/20; duplikat i obraz `--repeat-each=3`: 6/6; potem `down -v` tylko `mm-e2e`                     |

Znane ograniczenie z P9: wycięcie i wklejenie jedynego tematu pokazującego asset tablicy źródłowej (w duplikacie)
traci obraz — wycięty temat jest usuwany wcześniej, więc żaden żywy temat już go nie pokazuje (reszta treści zostaje,
z komunikatem).

Do zrobienia później (follow-upy):

- Akcja „Duplicate” na kartach tablic w dashboardzie (dziś tylko w ustawieniach tablicy — brakuje jej wszędzie
  indziej).
- Menu `⋯` na Radix Dropdown Menu (ADR), jeśli przybędzie pozycji (dziś ręczne: bez zamykania przy utracie fokusu).
- Kopiowanie assetów przy duplikacie i wklejaniu między tablicami (Faza 9, razem z kopiowaniem treści tablic).

## Faza 8.2 – Powiadomienia w aplikacji — ukończone (2026-12-07)

Gałąź `feat/notifications` (worktree `.claude/worktrees/notifications`, baza `083145e`), nie scalona do `main`.
Spec: `docs/superpowers/specs/2026-12-07-notifications-design.md`, plan: `docs/superpowers/plans/2026-12-07-notifications.md`.

**Zmiany:**

- **Zaproszenia do workspace po id** (`67f681a`): `POST /invitations/by-id/:invitationId/accept` (200, te same błędy co
  trasa z tokenem); `workspaces.member-joined` niesie opcjonalne `invitationId` (tylko takie zdarzenia oznaczają
  powiadomienia jako przeczytane).
- **Moduł `notifications`** (`89e95f7`, `a86304f`, `7aae1b6`): warstwy domain/application/infrastructure/presentation,
  komendy `CreateNotification`, `MarkNotificationAsRead`, `MarkAllNotificationsAsRead`, `DeleteNotification`,
  zapytania `GetUserNotifications` (kursor, od najnowszych) i `GetUnreadNotificationsCount`. REST: `GET /notifications`,
  `GET /notifications/unread-count`, `PATCH /notifications/:id/read`, `POST /notifications/read-all`.
- **Konsumenci outboxa** (idempotentni przez unikalny `(sourceEventId, userId)`): `member-invited` →
  `WORKSPACE_INVITATION`, `board-invitation-created` → `BOARD_INVITATION`, `board-permission-granted/-changed/-revoked`
  → `BOARD_PERMISSION_CHANGED`; przyjęcie zaproszenia (`board-invitation-accepted`, `member-joined` z `invitationId`)
  oznacza powiadomienia jako przeczytane.
- **Dostarczanie na żywo** (`e299e56`, `cd62f88`): osobna przestrzeń nazw Socket.IO `/notifications` z tym samym
  uwierzytelnianiem handshake'u co przestrzeń tablic (wspólny `createSocketAuthMiddleware`); zdarzenia
  `notification:created { notification, unreadCount }` i `notifications:changed { unreadCount }`; push dopiero po commicie
  transakcji; po odwołaniu sesji (wylogowanie, unieważnienie, zmiana hasła) gniazda tej sesji są rozłączane.
- **Web** (`1f5fede`, `cdf6e80`, `1a14de5`, `9737c38`): `features/notifications` (zapytania, cache, gniazdo otwierane raz w
  głównym `AppShell`, tylko gdy jest zalogowany `user`), dzwonek z licznikiem (`99+`), popover z listą i „Load more”, akcje: przeczytaj,
  przeczytaj wszystkie, usuń, Accept (zaproszenia), toasty na żywo. Po Accept odświeżane są tablice i workspace'y.
- Poprawki po końcowym review: gniazdo `/notifications` ponownie się uwierzytelnia (przy `connect_error` z kodem
  `UNAUTHENTICATED` odświeża cookie przez `usersApi.me()` i łączy się ponownie, z narastającym opóźnieniem jak w sesji
  tablicy; przy `io server disconnect` lub odmowie odświeżenia (401) nie próbuje dalej). Id powiadomienia niebędące UUID
  zwraca teraz 404 (`NotificationId.parse`) zamiast 500. Nieudany Accept oznacza element jako przeczytany tylko dla
  403/404/410/422 (błędy sieci i 5xx zostawiają go nieprzeczytanym).
- Dokumentacja: `API.md`, `WEBSOCKET_PROTOCOL.md`, `DATABASE.md` (Notification → Done), `ARCHITECTURE.md`.

**Odstępstwa i decyzje:**

- Dodatkowe `DELETE /notifications/:id` (nie ma go w sekcji 20 specyfikacji; potrzebne dla `DeleteNotificationCommand`).
- Przyjęcie zaproszenia do workspace po id zwraca 200 (jak trasa z tokenem), nie 201; błędy takie same jak przy tokenie.
- Przestrzeń nazw `/notifications`; przestrzeń tablic nie dołącza już do pokoi `user:{id}` (tab nie dostaje zdarzenia
  dwa razy). Port `USER_CHANNEL` wskazuje na nową przestrzeń nazw.
- Zamiast `notification:read` / `notification:deleted` ze specyfikacji używane jest istniejące w kontraktach
  `notifications:changed { unreadCount }` (odczyt, odczyt wszystkich, usunięcie); inne karty odświeżają listę zamiast ją łatać.
- Ponowne zaproszenie tego samego adresu oznacza wcześniejsze nieprzeczytane powiadomienia o zaproszeniu (ten sam
  workspace/tablica) jako przeczytane („supersede”); wykonywane po utworzeniu nowego, z wyłączeniem jego id, żeby
  ponownie dostarczone stare zdarzenie nie zastąpiło nowszego.
- Powiadamiają tylko zmiany uprawnień `DIRECT` wykonane przez kogoś innego (nie przyjęcie zaproszenia ani share link, nie
  zmiana własna).
- Nowa zależność `@radix-ui/react-popover` 1.3.3 w `packages/ui` (peery: React ^16.8–^19, zgodne z React 19).
- Dzwonek jest też w nagłówkach edytora tablicy i mapy myśli (trasa tablicy ma `fullscreen`, więc nagłówek powłoki jest
  ukryty). W czterech testach mapy myśli dzwonek jest zamockowany (brak `QueryClient`).
- Linki `?thread=` (wzmianki i odpowiedzi) są generowane, ale obsłuży je dopiero Faza 8.3 (trasa nie ma
  `validateSearch`, edytor parametr ignoruje).

**Znane braki i odroczone uwagi (z ledgera review):**

- Brak adaptera Socket.IO dla wielu instancji (jedna instancja, ADR-012).
- Przycisk × na elemencie listy jest widoczny dopiero po najechaniu, więc na urządzeniach dotykowych go nie widać.
- Dzwonek w nagłówku mapy myśli jest pokryty tylko mockami (bez testu z prawdziwym komponentem).
- Starsze zdarzenie zaproszenia przetworzone po nowszym mogłoby je zastąpić (rzadkie; łagodzone kolejnością supersede).
- Drobne: duplikat inwalidacji przy pierwszym połączeniu, test ponownego połączenia gniazda tylko jednostkowy,
  brak testu jednostkowego middleware'u uwierzytelniania gniazd, brak ogłaszania zmiany licznika czytnikom ekranu,
  handler rozłączania w `presentation/` zamiast `application/`.

**Weryfikacja (worktree `feat/notifications`):**

| Sprawdzenie                                                                   | Wynik                                                                                                                                                 |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build` | OK (kod 0): lint 14/14 (web: 0 błędów, 7 ostrzeżeń), typecheck 13/13, build 7/7                                                                       |
| `pnpm test --force` (bez cache)                                               | OK — web 905 (84 pliki), mindmap-engine 442, api 325, canvas-engine 129, contracts 110, api-client 21, ui 7, utils 6                                  |
| `pnpm test:integration` (Docker, Testcontainers)                              | OK — 13 zestawów / 134 testy (65 s), w tym `notifications.int-spec.ts`; bez timeoutów                                                                 |
| Playwright full-stack `e2e/stack/notifications.spec.ts`                       | Nie uruchomiono ponownie w tym kroku; przeszedł 1/1 w Task 7 na osobnym stosie (projekt Compose `board-notif`, port 8088), potem `down -v` tylko jego |
| Ręczne sprawdzenie w przeglądarce (dotyk, nagłówek mapy myśli)                | Nie wykonano                                                                                                                                          |

**Następny krok:** końcowe review gałęzi `feat/notifications` i scalenie do `main` (po zgodzie użytkownika); potem 8.3
(komentarze i wzmianki — obsługa linków `?thread=`), 8b.2+ wg planu.

## Faza 8.3 – Komentarze i wzmianki — ukończone (2026-12-07)

Gałąź `feat/comments` (worktree `.claude/worktrees/comments`, baza `fa3cfa3` = lokalny `main` z fazą 8.2), nie scalona do
`main`. Spec: `docs/superpowers/specs/2026-12-07-comments-design.md`, plan: `docs/superpowers/plans/2026-12-07-comments.md`.

**Zmiany:**

- **Kontrakty, schemat, port widzów** (`953a3cc`): `@board/contracts` (`CommentThread`, żądania, `MentionableUser`,
  zdarzenia `comment:*`), migracja `20261207112713_comments` (`comment_threads`, `comments`, `comment_mentions`),
  `BoardAccessSummary.canManage`/`archived` i port wyliczający widzów tablicy (`WorkspaceDirectory.listMembers`).
- **Domena** (`913399d`): agregat `CommentThread` z komentarzami, status OPEN/RESOLVED, miękkie usuwanie komentarza
  (zostaje placeholder), wzmianki jako tokeny `<@userId>` filtrowane do widzów, zdarzenia
  `comment-thread-created`, `comment-added`, `comment-edited`, `comment-thread-deleted`.
- **REST** (`8774694`, poprawka `b790d2f`): 10 tras (lista, utworzenie, odczyt, odpowiedź, `resolve`, `reopen`, `seen`,
  edycja, usuwanie, `mentionable-users`), ponawianie zapisów przy konflikcie wersji (4 próby), identyczne 404 dla
  nieistniejących i niedostępnych id.
- **Powiadomienia** (`eae80cb`): konsumenci outboxa tworzą `USER_MENTION` i `COMMENT_REPLY` (link
  `?thread=`), pomijają autora, sprawdzają dostęp odbiorcy; usunięcie wątku usuwa jego powiadomienia
  (`deleteBySubject`), `seen` oznacza je jako przeczytane.
- **Realtime i odpięcie pinów** (`df6ea7b`): `comment:thread-upserted` / `comment:thread-deleted` do pokoju tablicy po
  commicie (poza strumieniem operacji kanwy); usunięcie elementu zapisuje pozycję pinu w `detachedX/Y`, przywrócenie ją
  czyści.
- **Web – dane** (`f8eef9d`, poprawka `34ac392`): `commentsApi` (api-client), zapytania i cache (`upsertThread` odrzuca
  starsze wersje), `useCommentEvents`, odświeżenie listy po ponownym dołączeniu do pokoju (po zakończeniu `join`).
- **Web – UI** (`2d2554e`, `3f6c9ae`): narzędzie `comment` (klawisz **C**), piny, kompozytor z wzmiankami, popover wątku
  (odpowiedzi, edycja, usuwanie, resolve/reopen), panel komentarzy z filtrem, przełącznik widoczności pinów.
- **Linki z powiadomień** (`e699ab3`, poprawka `448f2cc`): `validateSearch` (`thread`), `useThreadDeepLink` (otwarcie
  wątku z listy lub po `GET`, jednokrotnie na montowanie, odporne na StrictMode), komunikat dla usuniętego wątku; test
  e2e na stosie (`e2e/stack/comments.spec.ts`).
- Dokumentacja: `API.md`, `WEBSOCKET_PROTOCOL.md`, `DATABASE.md`, `DOMAIN_MODEL.md`, `ARCHITECTURE.md`,
  `IMPLEMENTATION_PLAN.md`.

**Odstępstwa i decyzje:**

- Dodatkowe endpointy poza sekcją 20 specyfikacji: `POST /comment-threads/:id/seen` (oznacza powiadomienia wątku jako
  przeczytane) i `GET /boards/:id/mentionable-users?q=` (max 20 widzów tablicy; 403 dla VIEWER).
- `DELETE /comments/:id` zwraca 200 z wątkiem (komentarz staje się placeholderem) albo 204, gdy wątek zniknął. Wątek jest
  usuwany, gdy nie zostaje żaden żywy komentarz (także gdy usunięto ostatnią odpowiedź po usuniętym pierwszym komentarzu).
- `canManage` używa `BoardAccessPolicy.canManage`: na tablicach PRIVATE właściciel/admin workspace'u, który nie zarządza
  tablicą, nie usunie cudzych komentarzy.
- Użytkownik tylko wspomniany nie jest uczestnikiem wątku (nie dostaje `COMMENT_REPLY`); uczestnicy to twórca wątku
  (nawet po usunięciu jego komentarza) i autorzy żywych komentarzy. Scenariusz testu integracyjnego z planu poprawiono.
- Odpowiedź w wątku RESOLVED jest dozwolona i nie otwiera go ponownie (spec milczy).
- Zamiast toasta komunikaty błędów to lokalna notka edytora (`CommentsNotice`, jak `HistoryNotice`): w aplikacji nie ma
  ogólnego mechanizmu toastów (toasty powiadomień przyjmują tylko `Notification`).
- `BoardReadOnlyException` ma kategorię FORBIDDEN (403), a nie RULE_VIOLATION (422).
- Dodany `WorkspaceDirectory.listMembers` oraz port `NOTIFICATION_INBOX` z `deleteBySubject` (poza briefem).
- COMMENTER na mapach myśli nadal działa jak VIEWER (komentarze tylko na tablicach; mapy: `COMMENTS_NOT_SUPPORTED`).
- Test e2e: B oznacza powiadomienie o zmianie roli jako przeczytane, żeby dzwonek pokazywał dokładnie `1`.
- Migracja `20261207112713_comments` powstała przez `prisma migrate diff` / jednorazową bazę (kontener
  postgres:18-alpine, usunięty), a nie przez `db:migrate` na działającej bazie.
- Brak osobnego zdarzenia domenowego `UserMentioned`: wzmianki jadą w `comments.comment-added` i
  `comments.comment-edited` (`newlyMentioned`).
- Brak nowych zależności i brak ADR (bez zmian technologii).

**Znane braki i odroczone uwagi (z ledgera review):**

- Edycja bez zmian treści nadal zwiększa `editedAt` i wysyła `CommentEdited`; `Comment.props` jest publiczne.
- Usunięcie pojedynczego komentarza nie usuwa powiadomień o nim (tylko usunięcie wątku).
- `mentionable-users` ładuje wszystkich widzów i filtruje w pamięci (bez paginacji); na zarchiwizowanej tablicy 403
  bez dokumentacji; `MarkThreadSeen` ładuje cały wątek; idempotentne resolve/reopen nadal zapisuje i rozgłasza.
- Brak testu idempotencji przy ponownym dostarczeniu zdarzenia outboxa (jeden nieudany konsument powtarza wszystkie
  handlery zdarzenia); fragment edycji bez testu; pętla `access()` po odbiorcach.
- Rozgłoszenia mogą dotrzeć poza kolejnością (DTO ma `version`, web odrzuca starsze); późny upsert po usunięciu może
  przywrócić wątek do następnego odświeżenia; brak testu ponowienia w handlerze odpinania pinów.
- Pierwsze nieudane `join`, potem udane, nie odświeża listy; kolejność join → notify nietestowana jednostkowo.
- UI: kompozytor nie jest przycinany do widoku; kółko myszy nad pinem nie powiększa kanwy; `CommentLayer` buduje mapę
  elementów co klatkę; popover przy pinie poza ekranem przykleja się do krawędzi.
- Wątek z linku, który jest RESOLVED, otwiera popover, ale bez pinu, dopóki filtr panelu nie obejmuje rozwiązanych; mapy
  myśli zostawiają `?thread` w URL; w dev pod StrictMode `done()`/`get` mogą wykonać się dwa razy.
- Nazwa `useCommentComposerStore` obejmuje cały stan UI komentarzy; edytor kanwy importuje store komentarzy (sprzężenie).
- Późne rozgłoszenie upsertu może wskrzesić usunięty wątek u klientów do następnego odświeżenia (brak nagrobków).
- Ponowione dostarczenie `comment-added` przetworzone po `comment-thread-deleted` może odtworzyć powiadomienia dla
  usuniętego wątku (kliknięcie pokazuje „no longer exists”).
- Utworzenie wątku nie sprawdza, czy `elementId` istnieje i jest aktywny na tablicy.
- Usunięty użytkownik dostaje zdarzenia `comment:*`, dopóki rewalidacja outboxa nie usunie jego gniazda z pokoju (to
  samo okno co dla zdarzeń kanwy).
- `mentionable-users` zwraca e-maile wszystkich widzów tablicy każdemu komentującemu (decyzja produktowa wg kontraktu).

**Weryfikacja (worktree `feat/comments`, HEAD `448f2cc` + zmiany dokumentacji):**

| Sprawdzenie                                                                   | Wynik                                                                                                                                                                                              |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build` | OK (kod 0): lint 14/14 (web: 0 błędów, 7 ostrzeżeń), typecheck 13/13, build 7/7; web 1002 (97 plików), api 364, mindmap-engine 442, canvas-engine 129, contracts 114, api-client 28, ui 7, utils 6 |
| `pnpm test:integration` (Docker, Testcontainers)                              | OK — 14 zestawów / 155 testów (79 s); bez timeoutów i ponownych uruchomień                                                                                                                         |
| Playwright full-stack `comments.spec.ts` (2) + `notifications.spec.ts` (1)    | OK — 3/3 (14 s) na osobnym stosie (projekt Compose `cmt-e2e`, `127.0.0.1:8089`), potem `down -v` tylko jego i usunięcie obrazów `cmt-e2e/*`                                                        |
| Ręczne sprawdzenie w przeglądarce (kompozytor, pozycja pinów, klawiatura)     | Nie wykonano                                                                                                                                                                                       |

Uwaga: pierwsze uruchomienie łańcucha sprawdzeń zatrzymało się na `format:check` (niesformatowany `docs/DATABASE.md`);
po `prettier --write` cały łańcuch przeszedł.

**Następny krok:** przegląd końcowy gałęzi `feat/comments` i scalenie do `main` (po zgodzie użytkownika), ręczne sprawdzenie
komentarzy w przeglądarce; potem pozostałe punkty Fazy 8, 8b+ i Faza 9 wg planu.

## README i zrzuty ekranu — aktualizacja (2026-12-07)

**Co zmieniono:**

- `README.md`: tabela funkcji uzupełniona o narzędzia diagramowe, mapy myśli, komentarze, powiadomienia, zaproszenia
  i share linki; nowa galeria zrzutów; lista modułów API (mind maps, comments, notifications) i pakietów
  (`mindmap-engine`); sekcja „Status” zgodna z planem.
- Nowe zrzuty w `docs/images/`: `flowchart.png`, `er-diagram.png`, `uml.png`, `bpmn.png`, `mindmap.png`,
  `comments.png`, `notifications.png`; `sharing.png` wygenerowany na nowo (role, zaproszenie e-mail, share link).
  `editor.png`, `export.png`, `board-export.png` i `workspace.png` bez zmian.
- Skrypt zrzutów `apps/web/e2e/readme/screenshots.spec.ts` + `playwright.readme.config.ts`
  (`pnpm --filter @board/web screenshots`, opcjonalnie `SCREENSHOTS_DIR`): tworzy własnych użytkowników i tablice
  (diagramy przez `POST /boards/:id/operations`, mapa przez `/mindmap/operations`, komentarze i zaproszenia przez UI).
  Nie jest częścią zestawów E2E.

**Weryfikacja:**

| Sprawdzenie                                                                    | Wynik                                                                                                             |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `pnpm --filter @board/web screenshots` (`E2E_BASE_URL=http://localhost:8090`)  | OK — 1/1 (~30 s) na osobnym stosie (projekt Compose `readme-shots`, `127.0.0.1:8090`), potem `down -v` tylko jego |
| Zrzuty obejrzane ręcznie                                                       | OK — po poprawkach układu (etykiety schematu blokowego, strzałki UML, równoległe gałęzie BPMN)                    |
| ESLint i Prettier dla nowych plików, `turbo run typecheck --filter=@board/web` | OK                                                                                                                |

## Canvas engine → WASM (Rust): W0 – pomiar i bramka decyzyjna — ukończone (2026-12-07)

Plan: [`superpowers/plans/2026-12-07-canvas-engine-wasm.md`](superpowers/plans/2026-12-07-canvas-engine-wasm.md).
Gałąź `perf/canvas-engine-w0`.

**Dodane:**

- `packages/canvas-engine/bench/` — benchmarki gorących ścieżek (culling przy zmianie viewportu, `idsInRect`,
  `topmostHit`, `snapToElements`, routing konektorów) dla 1k / 5k / 20k elementów; `pnpm --filter @board/canvas-engine bench` (osobny `vitest.bench.config.ts`, poza `pnpm test`; mierzy zbudowany `dist/`).
- `spikes/canvas-wasm-w0/` — spike do wyrzucenia: Rust → `wasm32-unknown-unknown` bez zależności (surowe eksporty) +
  harness porównujący TS dziś / TS na `Float64Array` / WASM, z kontrolą zgodności wyników przed pomiarem.

**Wynik:** bramka niespełniona. Przyspieszenie daje płaski układ danych, nie WASM: culling 5k — TS dziś 419 µs,
TS na `Float64Array` 104 µs, WASM 99 µs; routing 2 500 konektorów — TS dziś 5,5 ms, TS flat 1,2 ms, WASM 2,7 ms
(libm na wasm32 wolniejszy od V8). Szczegóły i rekomendacja (indeks sceny w TS) w planie, „Wyniki W0”.

**Weryfikacja (uruchomione):** `pnpm --filter @board/canvas-engine bench`, `node spikes/canvas-wasm-w0/bench.mjs`
(zgodność: identyczne ID cullingu i hit-testu, trasy ≤ 1e-9), `cargo clippy` + `cargo fmt --check` (OK), `pnpm format:check` (OK),
`pnpm typecheck` (13/13 OK), `pnpm lint` (0 błędów; 7 ostrzeżeń w `@board/web` — kod tej gałęzi go nie dotyka), testy `@board/canvas-engine` (129/129 OK; inne pakiety bez zmian, nie uruchamiane).

**Nie wykonane:** profil w przeglądarce (zbędny dla decyzji — WASM nie wygrywa z TS nawet przy 100% udziału silnika
w klatce; potrzebny przed ewentualną optymalizacją w TS).

## Canvas engine — optymalizacja w TS (krok 1) — ukończone (2026-12-07)

Gałąź `perf/canvas-engine-w0`, po decyzji z W0 (WASM nie daje zysku ponad płaski układ danych w TS).

**Zmienione:**

- `@board/canvas-engine`: `boundingRect`, `cullTargets`, `idsInRect`, `hitTestBox`, `snapToElements`,
  `resolveConnector` i routing `orthogonal` przepisane bez pośrednich tablic/obiektów; publiczne API bez zmian.
- Nowy `SceneIndex` (eksport pakietu): granice sceny w `Float64Array`, `cull` / `intersecting`.
- `apps/web`: `elements-layer.tsx` buduje `SceneIndex` raz na zmianę `order`/`elements` i tylko go odpytuje przy
  pan/zoom; `element-drag.ts` zbiera podpięte konektory raz na starcie dragu zamiast przy każdym ruchu.

**Wynik (5k elementów):** zdarzenie viewportu 519 → 33 µs, `idsInRect` 365 → 95 µs, snap 33 → 5 µs, routing
2 500 konektorów 6,7 → 1,6 ms; `topmostHit` bez zmian. Tabela w planie („Optymalizacja w TS”).

**Weryfikacja (uruchomione):** `src/hot-paths.parity.test.ts` — wyniki identyczne ze starymi implementacjami na losowych
scenach (z obrotami, wolnymi końcami, wierszami ER, pętlami); `pnpm test` (13/13 zadań), testy `@board/web` 1002/1002,
`typecheck` + `lint` dla `@board/web` i `@board/canvas-engine` (0 błędów, te same 7 ostrzeżeń w `@board/web`),
`pnpm format:check`, `pnpm --filter @board/canvas-engine bench`.

**E2E (uruchomione):** smoke `pnpm --filter @board/web test:e2e` — 5/5 smoke OK; 1 błąd w
`e2e/readme/screenshots.spec.ts` (istniejący od 14bdf78: spec zrzutów README nie jest wykluczony z konfiguracji smoke i
wymaga stacku — niezwiązany z tą zmianą). Full-stack `playwright.stack.config.ts` (`E2E_BASE_URL=http://localhost:8091`)
— 71/71 OK (2,0 min) na osobnym projekcie Compose `perf-e2e` (nginx tylko na `127.0.0.1:8091`, obrazy `perf-e2e/*`),
potem `down -v` tylko tego projektu i usunięcie jego obrazów; stack użytkownika `board` nietknięty.

**Nie wykonane:** profil w przeglądarce przed/po i ręczny test dużej tablicy.

## Faza 8c – zwijanie tematów na mapie: kontrolka „−” — ukończone (2026-12-10)

**Stan przed zmianą (sprawdzony w kodzie):** zwijanie istniało od MM1 — `collapsed` jako stan widoku per użytkownik
(`GET/PUT /v1/boards/:boardId/mindmap/view`, tabela `mind_map_view_states`, zapis 1 s po ostatniej zmianie
— `use-view-state.ts`), `visibleTree` w `@board/mindmap-engine` (zwinięte poddrzewa nie są rysowane ani układane),
plakietka z liczbą ukrytych potomków (kliknięcie rozwija), skróty Mod + / (zwiń / rozwiń) i Mod + Alt + / (rozwiń
wszystko), pozycja w menu kontekstowym, zaznaczenie przechodzi na zwijany temat, nawigacja strzałkami i konspekt
omijają ukryte tematy, viewer też może zwijać. Brakowało tylko sposobu na **zwinięcie** gałęzi myszą / dotykiem na
samej mapie.

**Dodane:**

- `topic-node.tsx`: temat z narysowanymi dziećmi (nie temat centralny ani temat fokusu) pokazuje po najechaniu lub
  gdy jest zaznaczony (dotyk) kontrolkę „−” (`fold-control`) w miejscu plakietki; kliknięcie zwija gałąź, po czym
  w tym samym miejscu pojawia się plakietka z liczbą ukrytych. Uchwyt „+” (dodaj dziecko) przesuwa się wtedy obok
  „−” wzdłuż krawędzi (pod nią przy `LEFT`/`RIGHT`, w prawo przy `DOWN`/`INDENT`), żeby nie leżał na liniach dzieci;
  przy liściach zostaje na miejscu. Props `onExpand` → `onToggleFold`, nowy `foldable` (liczony w `map-view.tsx`
  z `map.visible`; w eksporcie PNG zawsze `false`).
- Testy jednostkowe (`topic-node.test.tsx`, +6): „−” po najechaniu i kliknięcie, „+” obok „−” (także `INDENT`),
  „−” dla zaznaczonego tematu u viewera bez „+”, liść bez „−”, zwinięty temat tylko z plakietką.
- E2E (`mindmap.spec.ts`): „the "−" control folds a topic on the map and the fold is kept after reload” — najechanie,
  kliknięcie „−”, `PUT /view` → 204, plakietka, po przeładowaniu gałąź nadal zwinięta, strzałka w dół omija ukryty
  temat.
- Poprawka niestabilnego E2E „a labelled relationship…”: test czeka, aż krzywa relacji przyjmuje kliknięcia (Konva
  rysuje canvas trafień klatkę po pojawieniu się linii — w nieudanych przebiegach `getIntersection` nie zwracał
  niczego w żadnym punkcie krzywej).

**Weryfikacja (uruchomione):**

| Sprawdzenie                                                                   | Wynik                                                                                                      |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build` | OK — web 1009, mindmap-engine 442, API 364, canvas-engine 134, contracts 114, api-client 28, ui 7, utils 6 |
| `mindmap.spec.ts` na osobnym stosie (`-p fold-e2e`, `127.0.0.1:8092`)         | OK — 21/21; nowy test i test relacji `--repeat-each=8`: 16/16                                              |
| Pełny full-stack E2E (`playwright.stack.config.ts`)                           | 70/72 + 71/72 w dwóch przebiegach; błędy tylko w testach tablic (patrz niżej)                              |

Stos E2E: tylko `docker-compose.yml` + tymczasowy override z tagami obrazów `fold-e2e/*`, `WEB_URL` /
`S3_PUBLIC_ENDPOINT` na `http://localhost:8092`, `AUTH_RATE_LIMIT_PER_MINUTE=1000` (przy domyślnych 10 rejestracja
w 21 testach kończy się „Too many attempts”; liczniki w Redisie tego stosu czyszczone `FLUSHALL` przed przebiegiem).
Po testach `down -v` tylko tego projektu i usunięcie jego obrazów; stos `board` nietknięty. Uruchomiony stos `board`
to build produkcyjny, więc nie nadaje się do E2E nowego kodu bez przebudowy.

**Nie wykonane / otwarte:**

- Niestabilny E2E tablic `board-sharing.spec.ts` („a member given the Editor role…”, 1/3 przy `--repeat-each=3`)
  i jednorazowo `undo-export.spec.ts` — kod niezmieniany w tym kroku, przyczyna nie badana.
- Stan zwinięcia nie jest synchronizowany na żywo między kartami / urządzeniami tego samego użytkownika — inna karta
  wczyta go przy następnym otwarciu mapy (zgodnie z ADR-020: stan widoku per użytkownik, poza dziennikiem). Brak
  odstępstwa od specyfikacji, więc bez nowego ADR.
- Ręczne sprawdzenie w przeglądarce (wygląd „−” / „+” w każdym układzie) — tylko testy automatyczne.
