# Plan implementacji – Collaborative Whiteboard

Źródło wymagań: [`app-description.md`](app-description.md) (sekcje 1–40).
Ten dokument jest żywą checklistą (wymóg z sekcji 40, pkt 1 i 20) — aktualizowany po każdej fazie.
Bieżący stan prac: `docs/PROGRESS.md` (tworzony w Fazie 1).

---

## 0. Stan wyjściowy i ustalenia wstępne

**Repozytorium (2026-12-01):** brak commitów; są tylko `app-description.md`, `.gitignore`,
pusty `package.json` z `npm init` (do zastąpienia rootem monorepo) oraz `.claude/skills/`.
Monorepo powstaje bezpośrednio w katalogu `board/` (spec używa nazwy `miro-clone/` tylko poglądowo).

**Środowisko lokalne (zweryfikowane):** Node 24.23.0 przez nvm (24.4.1 było za stare — patrz D6), pnpm 10.22.0, Docker 29.10.1, Docker Compose v5.8.1.

**Wersje kluczowych pakietów (npm, tag `latest`, 2026-12-01):**

| Pakiet                  | Wersja           | Uwagi                                                                       |
| ----------------------- | ---------------- | --------------------------------------------------------------------------- |
| `@nestjs/core`          | 12.6.3           | engines: node >= 20 ✔                                                       |
| `@nestjs/cqrs`          | 12.1.3           |                                                                             |
| `@tanstack/react-start` | 1.170.0          |                                                                             |
| `react`                 | 19.3.1           |                                                                             |
| `konva` / `react-konva` | 10.12.0 / 19.3.2 |                                                                             |
| `tailwindcss`           | 4.3.5            |                                                                             |
| `turbo`                 | 2.11.13          |                                                                             |
| `prisma`                | **8.0.0-rc.36**  | ⚠ tag `latest` wskazuje RC — patrz decyzja D1                               |
| `typescript`            | **6.0.3**        | `latest` = 7.0.2, ale `typescript-eslint` 8.74 wymaga `<6.1.0` (decyzja D5) |

### Decyzje (D1–D4 zaakceptowane 2026-12-01)

- **D1 – Wersja Prisma.** Rekomendacja: ostatnia stabilna linia 7.x (`7.10.1`, tag `prev`) zamiast RC 8.0.
  Prisma 7 wymaga `prisma.config.ts`, driver adaptera (`@prisma/adapter-pg`) i jawnego `output` generatora —
  uwzględnione w Fazie 1. Multi-file schema (sekcja 19) jest wspierane. Zapis w ADR-005.
- **D2 – Moduły ESM vs CommonJS (rozstrzygnięte w 1.3).** Pakiety współdzielone: ESM. `apps/api`: CommonJS
  (`module: nodenext`), zgodnie z oficjalnym szablonem Nest 12 — pakiety Nest 12 są ESM-only i ładowane przez
  `require(esm)`. Klient Prisma generowany jako CJS z importami `.js`. → ADR-001.
- **D3 – Tokeny (zrewidowane 2026-12-01 w ADR-014).** Pierwotnie: access token w pamięci frontendu + refresh w cookie.
  Zmienione na: **oba tokeny w ciasteczkach HttpOnly** (+ CSRF double-submit i kontrola `Origin`), bo spec wymaga
  HttpOnly cookies (sekcja 29) i przekazywania ciasteczek w SSR (sekcja 21) — token w pamięci przeglądarki nie działa przy SSR. → ADR-014.
- **D4 – Klucz porządku elementów (`orderKey`).** Fractional indexing (np. pakiet `fractional-indexing`). → ADR-010.
- **D5 – Wersja TypeScript (przyjęte 2026-12-01).** TypeScript 6.0.3 zamiast 7.x — `typescript-eslint` 8.74 ma peer `typescript >=4.8.4 <6.1.0`.
  Upgrade do 7.x, gdy `typescript-eslint` go obsłuży. → ADR-001.
- **D6 – Minimalna wersja Node (przyjęte 2026-12-01).** Node ≥ 24.15 (`engines`, `.nvmrc` = 24) — wymagane przez
  `@nestjs/schematics` 12 i `jsdom` 30+. Lokalnie Node 24.23.0 przez nvm. → ADR-001.

Każde odstępstwo od specyfikacji zapisujemy jako ADR (sekcja 40, pkt 21).

---

## 1. Zasady prowadzenia prac

1. Fazy realizujemy po kolei; każda kończy się **działającym** środowiskiem `docker compose up`.
2. Każda faza ma kryteria akceptacji i jest weryfikowana faktycznie uruchomionymi komendami
   (`pnpm lint`, `pnpm typecheck`, `pnpm test`, build obrazów) — wyniki trafiają do `docs/PROGRESS.md`.
3. Testy piszemy razem z logiką biznesową (TDD dla domeny i canvas-engine).
4. Granice architektoniczne (DDD / Clean Architecture / CQRS, sekcja 5) obowiązują od pierwszego modułu.
5. Jeden commit / PR na logiczny krok w obrębie fazy; Definition of Done z sekcji 39.

---

## 2. Fazy

### Faza 1 – Fundament projektu

Podzielona na kroki, każdy weryfikowalny osobno.

**1.1 Monorepo**

- [x] `pnpm-workspace.yaml`, root `package.json`, `turbo.json` (pipelines: `build`, `dev`, `lint`, `typecheck`, `test`, `test:integration`).
- [x] `packages/typescript-config` (base / node / nest / react / library, `strict: true`).
- [x] `packages/eslint-config` (flat config: base / node / react) + wspólny Prettier.
- [x] `.editorconfig`, `.nvmrc` (24), `.gitignore` uzupełniony.

**1.2 Pakiety współdzielone (szkielety)**

- [x] `packages/contracts` – Zod 4: enumy domenowe, `Id`, `Revision` (BigInt jako string), paginacja kursorowa, kontrakt błędów, health. Kontrakty operacji/WS dochodzą w Fazach 5–6.
- [x] `packages/canvas-engine` – czysty TS, Vitest; bez zależności od React/Nest/Prisma. Transformacje viewportu (sekcja 23).
- [x] `packages/utils`, `packages/ui` (shadcn/ui + Tailwind 4, `Button`, tokeny), `packages/api-client` (klient HTTP + normalizacja błędów).

**1.3 Backend `apps/api`**

- [x] NestJS 12 + `@nestjs/cqrs`, Pino (`nestjs-pino`), `ConfigModule` z walidacją env (Zod).
- [x] Struktura `src/modules/*` zgodna z sekcją 5.2 + `src/shared/` (kernel: `AggregateRoot`, `DomainEvent`, `DomainException` z kategorią i `reason`, globalny filtr → `ErrorResponse`).
- [x] Prisma (D1): multi-file schema w `prisma/schema/`, `prisma.config.ts`, adapter pg, `PrismaService`.
- [x] Redis client (`ioredis`), Swagger pod `/api/docs` (wyłączony w produkcji).
- [x] `GET /api/health/live`, `GET /api/health/ready` (Postgres + Redis, timeout 1 s, 503 przy awarii).
- [x] Jest (unit, 12 testów) + Testcontainers (integration, 5 testów).

**1.4 Frontend `apps/web`**

- [x] TanStack Start 1.170 (SSR, serwer `srvx`) + Router + Query (`QueryClient` per request), Tailwind 4, shadcn/ui (`@board/ui`), Lucide.
- [x] Struktura wg sekcji 21 (katalogi `features/*` powstają z funkcjami), layout `AppShell`, `/` (z live statusem API), `/login` (jawny placeholder), 404, error boundary.
- [x] Vitest (4 testy) + Playwright (4 testy smoke na buildzie produkcyjnym).

**1.5 Infrastruktura**

- [x] `docker-compose.yml` + `.dev.yml` + `.prod.yml`: `web`, `api`, `postgres`, `redis`, `minio`, `minio-init`, `migrate`, `nginx`.
- [x] Hot reload (bind mount + wolumeny `node_modules`), healthchecki, dedykowana sieć, wolumeny trwałe.
- [x] Nginx: `/` → web:3000, `/api/` i `/socket.io/` → api:4000 (WebSocket upgrade), `/storage/` → MinIO.
- [x] Dockerfile multi-stage (dev/prod) dla `api` i `web`, użytkownik non-root. Produkcja: HTTPS, restart policies, brak portów DB/Redis.
- [x] `.env.example` (sekcja 31).

**1.6 CI i dokumentacja**

- [x] GitHub Actions (`.github/workflows/ci.yml`): install, format check, lint, typecheck, unit, integration, build, docker build + E2E i smoke test Compose. CD — Faza 11.
- [x] `README.md`, `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/PROGRESS.md`, szkielety `DOMAIN_MODEL.md`, `DATABASE.md`, `API.md`, `WEBSOCKET_PROTOCOL.md`.
- [x] ADR-001…006 i 014 gotowe (indeks: `docs/adr/README.md`); pozostałe (007–013, 015, 016) przy fazach, których dotyczą.

**Kryteria akceptacji:** `docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build` stawia
wszystkie usługi zdrowe; `http://localhost/` serwuje SSR, `http://localhost/api/health/ready` zwraca 200;
`pnpm lint && pnpm typecheck && pnpm test` przechodzi; CI zielone.

**Status Fazy 1 (2026-12-01): ukończona** — wszystkie kryteria spełnione i sprawdzone lokalnie. „CI zielone” do potwierdzenia
po wypchnięciu repozytorium na GitHub (brak remote'a); workflow przeszedł `actionlint`, a każdy job został odtworzony lokalnie.

---

### Faza 2 – Uwierzytelnianie (sekcje 7, 29)

- [x] Domena Identity: agregaty `User` i `Session` (rotacja z wykrywaniem reuse), VO `Email`, `DisplayName`, `Password`, `PasswordHash`, `UserId`, `SessionId`, zdarzenia domenowe.
- [x] Argon2id, rejestracja, logowanie, wylogowanie, refresh token rotation z detekcją reuse (+ okno 15 s na równoległe odświeżenie).
- [x] Globalny guard tokenu (cookie lub Bearer, deny-lista sesji w Redis), `@Public()`, `@CurrentAuth()`, CSRF (double submit + `Origin`), Helmet, rate limiting w Redis (globalny + ścisły dla logowania/rejestracji).
- [x] `GET/PATCH /users/me`, zmiana hasła (wylogowuje inne sesje), lista i unieważnianie sesji.
- [x] Frontend: formularze (TanStack Form + Zod z kontraktów), sesja w SSR (server function z przekazywaniem i odświeżaniem ciasteczek), chronione trasy, ustawienia profilu i bezpieczeństwa, odświeżanie tokenu w `api-client`.
- [x] Testy: unit (domena, handlery, guardy, kodek), integracja (Testcontainers: pełne flow HTTP, rate limit), Playwright full-stack (7 scenariuszy) w CI.
- [x] ADR-014 (zaktualizowany).
- [ ] **Odłożone:** reset hasła (`RequestPasswordReset`, `ResetPassword`, model `PasswordResetToken`) — wymaga wysyłki e-maili (mailpit/SMTP); do zrealizowania razem z powiadomieniami (Faza 8).

**Akceptacja:** użytkownik rejestruje się, loguje, odświeża sesję, wylogowuje; nieautoryzowane trasy zwracają 401/przekierowanie.
**Status (2026-12-01): ukończona** (poza odłożonym resetem hasła).

### Faza 3 – Workspaces i Boards (sekcje 8, 9)

- [x] Workspace + członkostwo + role (Owner/Admin/Member/Guest wg spec), zaproszenia (bez maili w MVP — token pokazywany raz zapraszającemu).
- [x] Board: CRUD, widoczność, status (archiwizacja / soft delete), ulubione, duplikacja, wyszukiwanie, ostatnie; `BoardCanvasState` tworzony razem z tablicą.
- [x] Polityki uprawnień (podstawowe) jako domain policies (`Workspace`, `BoardAccessPolicy`).
- [x] Transactional Outbox (sekcja 28) — wprowadzony tu, bo pierwsze zdarzenia wymagające niezawodnego dostarczenia.
- [x] Frontend: dashboard, lista tablic, tworzenie tablicy, ulubione (+ ostatnie, workspace: członkowie, zaproszenia, ustawienia).
- [x] Testy (unit, integracja, Playwright full-stack — 5 scenariuszy) + ADR-002/003/004 zaktualizowane, ADR-015.

**Akceptacja:** pełny przepływ „utwórz workspace → utwórz tablicę → zobacz na dashboardzie” w Playwright.
**Status (2026-12-01): ukończona** (Playwright full-stack 12/12, trzy kolejne przebiegi).

### Faza 4 – Rdzeń silnika canvas (sekcje 10, 23, 24) — tylko stan lokalny

- [x] `canvas-engine`: transformacje world↔screen, viewport (zoom do kursora, zoom-to-fit), bounding boxy, hit-testing, resize/rotate z zachowaniem proporcji, ordering (fractional keys + rebalance), siatka, culling. TDD w Vitest.
- [x] Frontend: Zustand + Immer store edytora (osobne store'y: elementy, viewport, selekcja, narzędzia — sekcja 22).
- [x] React Konva: warstwy (grid, elementy, selekcja/transformer, overlay), nieskończony canvas, pan/zoom.
- [x] Elementy: sticky note, tekst, kształty podstawowe (prostokąt, elipsa, romb, trójkąt); drag, resize, rotate, delete, z-order.
- [x] Lewy toolbar, podstawowe skróty klawiszowe (+ panel właściwości, kontrolki zoomu).

**Akceptacja:** płynna edycja (~60 FPS przy kilkuset elementach) na stanie lokalnym; testy geometrii zielone.
**Status (2026-12-01): ukończona** — 60 FPS przy 512 elementach na obrazach produkcyjnych (patrz `PROGRESS.md`).

### Faza 4b – Media, rysowanie i połączenia (sekcje 10.1, 10.6–10.8, 14, 24) — dodana 2026-12-01 na prośbę użytkownika

Zakres przeniesiony przed Fazę 5 z Faz 7 (konektory, rysowanie odręczne) i 9 (assety, element Image). Decyzje użytkownika:
upload do MinIO od razu; „zakreślanie” = pióro + zakreślacz (+ gumka); wideo YouTube/Vimeo/Loom + karty linków z
podglądem pobieranym przez API.

- [x] Moduł Assets (API): presigned POST, weryfikacja treści/typu/wymiarów, presigned GET przez `/storage/`, quota, sprzątanie porzuconych uploadów. ADR-013.
- [x] Podglądy linków (API): oEmbed dla wideo, Open Graph dla stron, ochrona SSRF, cache w Redis, obraz podglądu jako asset.
- [x] Elementy `IMAGE`, `LINK` (karta + wideo w miejscu), `FREEHAND` (pióro, zakreślacz), `CONNECTOR` (proste, z grotami) w kontraktach i edytorze.
- [x] Wklejanie (obrazy, adresy), przeciągnij-i-upuść, wybór pliku, okno „Link or video”, gumka, uchwyty końców połączeń.
- [x] Testy: unit (engine, kontrakty, domena, SSRF, parser, komendy edytora), integracja z MinIO, Playwright (5 scenariuszy).

**Akceptacja:** wklejony obraz trafia do MinIO i wyświetla się z presigned URL; wideo odtwarza się na tablicy;
pociągnięcia i połączenia działają (połączenia podążają za elementami); testy zielone na obrazach produkcyjnych.
**Status (2026-12-01): ukończona** — szczegóły w `PROGRESS.md`.

### Faza 5 – Persystencja canvas (sekcje 10, 19)

- [x] Agregat `CanvasElement` + reguły biznesowe (geometria, przezroczystość, klucz porządku, blokada, usunięte, wersja); walidacja właściwości per typ przez port `ElementTypeRules`.
- [x] Prisma: `CanvasElement`, `BoardOperation`, rewizje `BoardCanvasState` (przeniesione do `canvas.prisma`), ograniczenia CHECK.
- [x] Komenda `ApplyBoardOperations`: transakcja, `SELECT … FOR UPDATE` na `BoardCanvasState`, idempotencja (`boardId+operationId`), optimistic concurrency per element, kaskadowe usuwanie połączeń, inkrementacja rewizji, zapis operacji.
- [x] Zapytania: snapshot tablicy (`REPEATABLE READ`), operacje od rewizji.
- [x] REST: `GET /boards/:id/canvas`, `GET` + `POST /boards/:id/operations` (fallback/autosave).
- [x] Frontend: ładowanie snapshotu, batching operacji (diff stanu potwierdzonego), autosave, ponawianie z tym samym ID, rekonsyliacja konfliktów, wskaźnik zapisu.
- [x] Testy integracyjne: idempotencja (też równoległe duplikaty), konflikty wersji, kolejność rewizji (równoległe batche). ADR-009, ADR-010.

**Akceptacja:** odświeżenie strony przywraca stan; duplikat operacji nie zmienia stanu; konflikt zwraca autorytatywny stan elementu.
**Status (2026-12-02): ukończona** — szczegóły w `PROGRESS.md`. Kopiowanie treści przy duplikowaniu tablicy przeniesione do Fazy 9 (razem z assetami).

### Faza 6 – Współpraca w czasie rzeczywistym (sekcja 11) — **koniec ścieżki do MVP-core**

- [x] Socket.IO gateway (cienki) → komendy CQRS; uwierzytelnianie handshake (cookie sesji, Origin); autoryzacja `board:join` i każdej operacji.
- [x] Pokoje `board:{id}`, `user:{id}`; ack/commit/reject; broadcast **po** commicie transakcji (także dla zapisów REST).
- [x] Presence i selekcje w Redis z TTL, kursory (volatile); throttling; rate limiting per połączenie; limity rozmiaru.
- [x] Klient: kolejka operacji pending, optimistic UI, rekonsyliacja, strumień rewizji (kolejność, duplikaty, luki), replay, snapshot fallback, ponowne wysyłanie z tymi samymi ID, ponowne łączenie po odświeżeniu sesji.
- [x] Testy scenariuszy z sekcji 32 w Playwright z wieloma kontekstami (+ odebranie dostępu w trakcie sesji).
- [x] ADR-007, ADR-008, ADR-012, ADR-016; `docs/WEBSOCKET_PROTOCOL.md`.

**Akceptacja:** 11-krokowy scenariusz z sekcji 32 przechodzi automatycznie.
**Status (2026-12-02): ukończona** — szczegóły w `PROGRESS.md`. Podglądy przeciągania (`element:preview`) odłożone.

### Faza 6b – Domknięcie MVP (sekcja 36)

Spec umieszcza undo/redo i eksport PNG w fazach 7 i 10, ale wymaga ich w MVP. Wyciągamy je tu:

- [x] Podstawowe undo/redo (operacje odwrotne wysyłane jako nowe operacje; przywracanie usuniętych przez `RESTORE_ELEMENT`; odmowa, gdy element zmienił ktoś inny).
- [x] Eksport PNG (po stronie klienta, render poza ekranem; cała tablica / zaznaczenie, rozdzielczość 1–3×, przezroczyste tło).
- [x] Przegląd checklisty MVP z sekcji 36 + Definition of Done (wynik w `PROGRESS.md`).

**Akceptacja:** wszystkie pozycje z sekcji 36 odhaczone i pokryte testami → **wydanie MVP**.
**Status (2026-12-02): ukończona** — wszystkie pozycje sekcji 36 zaimplementowane i przetestowane; uwaga do
„Basic board permissions” (edycja tylko dla właściciela tablicy i właścicieli/adminów workspace'u) w `PROGRESS.md`.

### Faza 7 – Zaawansowany edytor

(Proste konektory, rysowanie odręczne, duplikowanie i panel właściwości — zrobione w Fazach 4/4b.)

- [x] Kontrakty i backend: typy `FRAME` / `GROUP`, zmiana `parentId`, reguły hierarchii (bez zagnieżdżonych ramek, bez cykli), kaskadowe usuwanie członków, routing konektorów (ADR-017).
- [x] Grupowanie / rozgrupowanie (Ctrl/⌘ + G, Ctrl/⌘ + Shift + G), przesuwanie grupy, zaznaczanie wewnątrz grupy (dwuklik).
- [x] Ramki: narzędzie F, tytuły (edycja w miejscu), członkostwo elementów, eksport PNG ramki.
- [x] Kopiuj / wytnij / wklej przez schowek systemowy (także między tablicami), duplikowanie z członkami.
- [x] Wyrównanie i rozkład (panel właściwości); snapping do elementów z liniami pomocniczymi i do siatki (przełącznik), Alt wyłącza.
- [x] Minimapa, pływający pasek kontekstowy, okno skrótów (`?`).
- [x] Konektory łamane (orthogonal) i krzywe (bezier).
- [x] Testy jednostkowe, integracyjne i E2E.

**Status (2026-12-02): ukończona** — szczegóły w `PROGRESS.md`. Odłożone: skalowanie/obrót grup, przycinanie zawartości ramek, snapping przy zmianie rozmiaru.

### Faza 8 – Udostępnianie i komentarze (sekcje 12, 13, 17)

- [x] Role tablicowe (`BoardPermission`: EDITOR / COMMENTER / VIEWER dla członków i gości workspace'u), endpointy `/boards/:id/permissions`, sekcja „Sharing” w ustawieniach tablicy — **wyciągnięte przed Fazę 7 (2026-12-02) na prośbę użytkownika**.
- [x] `board:access:revoked` / `board:access:changed` w trakcie sesji WS (Faza 6, rozszerzone o zmiany uprawnień).
- [x] **8.1** Zaproszenia do tablic (e-mail; link pokazywany raz, akceptacja tylko przez adresata, goście workspace'u), share linki (tokeny jako hashe, wygasanie, bez własności, widoczność `SHARED_LINK`) — ADR-018.
- [x] **8.2** Powiadomienia (sekcja 17): moduł Notifications, zdarzenia z outboxa → PostgreSQL, dostarczanie przez WebSocket, zaproszenia (workspace, tablica), zmiany uprawnień.
- [x] **8.3** Wątki komentarzy (element / współrzędne), odpowiedzi, edycja/usuwanie, rozwiązywanie, wzmianki z powiadomieniami, narzędzie **C**. Tylko tablice (whiteboard): na mapach myśli COMMENTER nadal działa jak VIEWER (brak komentarzy do map).

### Faza 8b – Narzędzia diagramowe — dodana 2026-12-02 na prośbę użytkownika

Planowanie algorytmów, procesów biznesowych, schematów baz danych (encje, relacje) i diagramów UML. Na razie
diagramy są wyłącznie rysunkiem (bez generowania SQL/Prisma ani importu). Każda część ma osobny projekt w
`docs/superpowers/specs/`.

- [x] **8b.1** Konektory: etykiety (początek / środek / koniec), groty notacji ogólnej, UML i ER (kurza stopka),
      edycja w panelu i podwójnym kliknięciem — `2026-12-02-diagram-connectors-design.md`.
- [x] **8b.2** Algorytmy: symbole schematu blokowego (start/stop, wejście/wyjście, podproces, pętla), szybkie
      dokładanie kolejnego kroku — `2026-12-04-flowchart-symbols-design.md`, plan `2026-12-04-flowchart-symbols.md`.
- [x] **8b.3** Bazy danych (ER): encja jako tabela z kolumnami (nazwa, typ, PK/FK), relacje do wierszy —
      `2026-12-04-er-entities-design.md`, plan `2026-12-04-er-entities.md`.
- [x] **8b.4** UML: klasa z sekcjami atrybutów i metod; dalej diagramy sekwencji i stanów. Kolejność ustalona z
      użytkownikiem (2026-12-05): klasa → stany → sekwencje (pełne: komunikaty przypięte do linii życia) → 8b.5.
  - [x] Klasa UML — `2026-12-05-uml-class-design.md`.
  - [x] Diagram stanów — `2026-12-05-uml-state-diagram-design.md`.
  - [x] Diagram sekwencji — `2026-12-05-uml-sequence-diagram-design.md`.
- [x] **8b.5** Procesy biznesowe: tory (swimlanes), zdarzenia, bramki — `2026-12-05-bpmn-processes-design.md`.

### Poprawki edytora — dodane 2026-12-02 na prośbę użytkownika

- [x] Zoom kółkiem tylko z ⌘ (Ctrl), samo kółko przesuwa widok — ADR-019 (odstępstwo od spec 23).
- [x] Menu kontekstowe canvasu (prawy przycisk): wytnij / kopiuj / wklej / duplikuj, kolejność, grupowanie, blokada,
      usuwanie; na pustym canvasie wklej tutaj, zaznacz wszystko, dopasuj widok.
- [x] Kolor (paleta + własny) i grubość pióra oraz zakreślacza w opcjach narzędzia (zapamiętywane w przeglądarce).
- [x] Tekst: styl (nagłówki 1–3, akapit, mały tekst), rozmiar czcionki, pogrubienie, kursywa, kolor — w opcjach
      narzędzia i w panelu właściwości.
- [x] Wklejanie zwykłego tekstu jako pola tekstowego.

### Faza 8c – Mapy myśli — dodana 2026-12-02 na prośbę użytkownika (przed 8.2, 8.3 i 8b.2)

Osobny dokument w workspace (rodzaj tablicy `MIND_MAP`), wzorowany na XMind, z naciskiem na szybkie pisanie z
klawiatury. Projekt: `docs/superpowers/specs/2026-12-02-mind-maps-design.md`, decyzje: ADR-020 (rozszerzenie spec
10.1 / 36, ograniczone odstępstwo od ADR-016). COMMENTER działa jak VIEWER (od 8.3 komentuje na tablicach, ale na mapach myśli nadal działa jak VIEWER, bo komentarze są tylko na tablicach).

- [x] **MM1** Fundament i pisanie z klawiatury: `Board.kind`, moduł `mindmaps` (tematy, ustawienia mapy, operacje,
      dziennik, współbieżność, zwijanie per użytkownik), `@board/mindmap-engine` (układy `MAP`, `LOGIC_RIGHT`,
      `ORG_DOWN`), edytor z modelem klawiatury, edycja tytułów, przeciąganie (zmiana rodzica / kolejności), zwijanie,
      undo/redo, autozapis z kolejką offline w IndexedDB, widok konspektu, wpis w dashboardzie, role tylko do odczytu
      — plan `docs/superpowers/plans/2026-12-02-mind-maps-mm1-foundation.md`.
- [x] **MM2** Treść: notatki, markery, etykiety, hiperłącza, obrazy, style tematów, panel Format/Markery/Notatki,
      wyszukiwanie, pozostałe układy (`LOGIC_LEFT`, `TREE`), motywy, kolorowanie gałęzi, style linii — plan
      `docs/superpowers/plans/2026-12-02-mind-maps-mm2-content.md`, decyzje w addendum ADR-020.
- [x] **MM2b** Style: 7 nowych wbudowanych motywów (razem 12, z podglądem w panelu), tryby kolorowania gałęzi
      (`MONO`, `LEVEL`, `RAINBOW_FILL`), odstępy, grubość linii, zwężające się gałęzie, czcionka (systemowe), wzór tła;
      w tematach nowe kształty, grubość / styl obramowania, wyrównanie, podkreślenie / przekreślenie, kolor i grubość
      linii gałęzi (dziedziczone), paleta kolorów — projekt `docs/superpowers/specs/2026-12-03-mind-map-styles-design.md`,
      plan `docs/superpowers/plans/2026-12-03-mind-maps-mm2b-styles.md`, decyzje w addendum ADR-020.
- [x] **MM3** Struktura: relacje (etykiety, punkty kontrolne, groty), granice (boundaries) z tytułem, podsumowania
      (summaries) z tematem podsumowania i jego poddrzewem, tematy swobodne (podwójne kliknięcie, odpinanie
      przeciągnięciem, przypinanie); normalizacja zakresów na serwerze, narzędzia w pasku na dole mapy, skróty
      Mod + R / Mod + Shift + B / Mod + ], menu kontekstowe, konspekt (`Σ`, „Floating topics”) — plan
      `docs/superpowers/plans/2026-12-02-mind-maps-mm3-structure.md`, decyzje w addendum ADR-020.
- [x] **MM4** Widoki i wymiana: fokus na gałęzi (Mod + Shift + F, ścieżka okruszków), tryb zen (Mod + Shift + .),
      eksport PNG i Markdown (menu `⋯`), wklejanie wciętego tekstu / list Markdown, schowek gałęzi (Mod + C / X / V,
      Mod + D, menu kontekstowe) także między mapami, duplikowanie mapy z treścią (port kopiowania treści) — plan
      `docs/superpowers/plans/2026-12-02-mind-maps-mm4-views-exchange.md`, decyzje w addendum ADR-020.

- [x] **MM-fold** (2026-12-10) Przełącznik zwijania na mapie: temat z dziećmi pokazuje po najechaniu (lub gdy jest
      zaznaczony) kontrolkę „−”, która zwija gałąź; „+” przesuwa się obok niej. Zwijanie, plakietka z liczbą ukrytych
      potomków, skróty Mod + / i Mod + Alt + /, układ i zapis `PUT /view` — już z MM1.

**Faza 8c ukończona (2026-12-03).**

### Faza 9 – Assety i szablony (sekcje 14, 16)

Szablony + galeria, tworzenie tablic z szablonu, kopiowanie treści przy duplikowaniu tablicy (przeniesione z Fazy 5), miniatury tablic, lista assetów workspace'u, sprzątanie nieużywanych assetów, SVG/PDF. (MinIO z presigned URL, walidacja i element Image — zrobione w Fazie 4b, ADR-013.)

### Faza 10 – Historia i eksport (sekcje 15, 18)

Historia operacji, snapshoty, przywracanie, eksport JSON, przetwarzanie w tle tam, gdzie potrzebne.

### Faza 11 – Gotowość produkcyjna (sekcje 29–34)

Security review, optymalizacja wydajności i bazy, testy obciążeniowe współpracy, metryki (OpenTelemetry/Prometheus/Grafana), backupy, produkcyjny Compose + HTTPS, pipeline CD z tagowaniem SHA i rollbackiem.

---

## 3. Ryzyka

| Ryzyko                                                                  | Wpływ  | Mitygacja                                                                          |
| ----------------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------- |
| Prisma 8 tylko jako RC; zmiany w Prisma 7 (adaptery, config)            | Wysoki | D1: stabilne 7.x, ADR-005, izolacja Prisma w warstwie infrastructure               |
| ESM/CJS niespójność między Nest 12, Prisma 7, TanStack Start            | Średni | D2 rozstrzygnięte w kroku 1.3 zanim powstanie kod domenowy                         |
| Synchronizacja realtime (luki, duplikaty, kolejność)                    | Wysoki | Model server-authoritative, testy scenariuszy od początku Fazy 6                   |
| Wydajność Konva przy dużych tablicach                                   | Średni | Culling poza viewportem, osobne warstwy, `listening: false` dla statycznych węzłów |
| SSR TanStack Start + canvas (brak `window` na serwerze)                 | Niski  | Edytor renderowany tylko po stronie klienta (`ClientOnly` / lazy)                  |
| Presigned URL MinIO przez prefiks `/storage/` (podpis obejmuje ścieżkę) | Średni | Faza 9: osobny host dla storage lub publiczny endpoint bez prefiksu; ADR-013       |
| Brak oficjalnych obrazów MinIO                                          | Średni | Obrazy Chainguard przypięte po digeście; okresowa aktualizacja digestu             |
| Zakres specyfikacji vs czas                                             | Wysoki | Ścisłe trzymanie się MVP (Fazy 1–6b), reszta po wydaniu                            |

---

## 4. Następny krok

MVP ukończone (Fazy 1–6b), Faza 7, z Fazy 8: role tablicowe oraz 8.1 (zaproszenia do tablic, share linki), Faza 8b.1
(etykiety i groty konektorów), Faza 8b.2 (symbole schematu blokowego i „+” następnego kroku), Faza 8b.3 (encje ER) oraz Faza 8c (mapy myśli: MM1, MM2, MM2b, MM3, MM4). Fazy 8b.2 i 8b.3 są scalone do lokalnego `main`. Fazy 8b.4 i 8b.5 ukończone:
klasa UML, diagram stanów, diagram sekwencji i procesy biznesowe (gałęzie `feat/uml-class`, `feat/uml-state`, `feat/uml-sequence`, `feat/bpmn`, scalone do lokalnego `main`, niewypchnięte). Faza 8.2 (powiadomienia) scalona do lokalnego `main` (niewypchnięta). Faza 8.3 (komentarze i wzmianki, linki `?thread=` z powiadomień) ukończona na gałęzi `feat/comments` (jako jedyna czeka na końcowe scalenie do `main`; bazuje na lokalnym `main` z 8.2, `fa3cfa3`). Dalej:
scalenie 8.3, potem pozostałe punkty Fazy 8 i Faza 9 wg planu.
