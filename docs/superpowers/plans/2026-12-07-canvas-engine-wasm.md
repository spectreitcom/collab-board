# Plan: przepisanie `@board/canvas-engine` na Rust → WebAssembly

- **Data:** 2026-12-07
- **Status:** W0 wykonane 2026-12-07 — bramka niespełniona, przepisanie na WASM niezalecane („Wyniki W0” w kroku W0). Kolejne kroki
  (W1–W6) wstrzymane; wymagałyby akceptacji ADR-021 (zmiana technologii pakietu, spec 5/23, AGENTS.md).
- **Zakres:** `packages/canvas-engine` (≈1850 linii TS, 20 modułów, 129 testów). `@board/mindmap-engine` (≈4200 linii) —
  poza zakresem tego planu; ewentualnie osobny plan po wynikach W0/W4.
- **Bez zmian:** renderowanie (Konva / React Konva, ADR-006), Zustand, kontrakty, backend (API nie używa canvas-engine).

## 0. Stan wyjściowy i ryzyko główne

Konsumenci: tylko `apps/web` (≈70 plików: `features/canvas`, `features/mindmaps`, `comments`, `collaboration`).
Gorące ścieżki (wywoływane per klatka / per element):

| Funkcja                                                   | Miejsce                                   | Charakter                        |
| --------------------------------------------------------- | ----------------------------------------- | -------------------------------- |
| `cullTargets`, `cullRegion`                               | `components/layers/elements-layer.tsx:19` | O(n) przy każdym pan/zoom        |
| `idsInRect`                                               | `tools/select-tool.ts:58`                 | O(n) per ruch myszy w marquee    |
| `snapToElements`                                          | `utils/element-drag.ts:116`               | O(n) per ruch myszy przy drag    |
| `connectorRoute`/`resolveConnector`                       | `model/connectors.ts:85`                  | per konektor przy każdej zmianie |
| reszta (viewport, geometry, layouty ER/UML, arrowheads …) | wiele miejsc                              | pojedyncze, tanie wywołania      |

**Ryzyko główne:** większość API to małe, czyste funkcje na obiektach (`Point`, `Box`, `HitTarget` z `id: string`).
Każde przejście JS↔WASM kosztuje serializację obiektów i stringów — dla funkcji typu `worldToScreen` WASM będzie
**wolniejszy** niż JIT V8. Zysk jest realny tylko dla operacji wsadowych O(n) na płaskich buforach (`Float64Array`).
Dlatego plan zaczyna się od pomiaru i ma bramkę decyzyjną, a tanie funkcje mogą zostać w TS.

## 1. Zasady

1. **Publiczne API pakietu się nie zmienia** — `@board/canvas-engine` dalej eksportuje te same funkcje i typy z
   `src/index.ts`. Rust jest implementacją za fasadą TS; konsumenci w `apps/web` nie wymagają zmian (poza jednorazową
   inicjalizacją WASM).
2. **Parzystość przed przełączeniem** — każdy moduł przepisany na Rust przechodzi istniejące testy Vitest (przez fasadę)
   oraz testy porównawcze TS-vs-WASM na losowych danych (property-based, tolerancja `1e-9`).
3. **Implementacja TS zostaje jako referencja** do końca W5 (i jako fallback, jeśli WASM się nie załaduje).
4. **Moduł bez zysku zostaje w TS** — decyzja per moduł na podstawie benchmarku, nie „wszystko albo nic”.
5. Wersje przypięte dokładnie (Rust toolchain w `rust-toolchain.toml`, crate'y w `Cargo.lock`, `wasm-bindgen-cli` w tej
   samej wersji co crate `wasm-bindgen`).

## 2. Kroki

### W0 – Pomiar i bramka decyzyjna — ukończone (2026-12-07), wynik: **bramka niespełniona**

- [x] Benchmarki gorących ścieżek: `packages/canvas-engine/bench/hot-paths.bench.ts` (`pnpm --filter @board/canvas-engine bench`; Vitest 5 `bench` z kontekstu testu, mierzy zbudowany `dist/` ładowany natywnie przez
      Node). Layouty ER/UML pominięte — nie są wywoływane w pętlach per klatka.
- [ ] Profil w przeglądarce — **nie wykonany**; okazał się zbędny dla decyzji (patrz niżej: WASM nie wygrywa z TS
      nawet przy 100% udziału silnika w klatce). Przyda się dla ścieżki optymalizacji w TS.
- [x] Spike: `spikes/canvas-wasm-w0/` (Rust bez zależności, surowe eksporty `extern "C"`, czyli minimalny koszt
      granicy — wasm-bindgen dokłada narzut). Porty `cull`, `topmost_hit`, `route_orthogonal` + te same algorytmy w TS
      na płaskim `Float64Array`. Zgodność wyników sprawdzana przed pomiarem (TS = TS flat = WASM: identyczne ID,
      trasy ≤ 1e-9). WASM: 40 kB bez `wasm-opt`.
- [x] **Bramka:** niespełniona — kończymy plan WASM na W0. Rekomendacja: optymalizacja w TS („Wyniki W0” w kroku W0).

#### Wyniki W0 (Apple M1 Max, Node 24.22, `node spikes/canvas-wasm-w0/bench.mjs`)

Średnia w µs na wywołanie (p99 w surowym wyniku spike'a):

| Ścieżka (n elementów)                 | TS dziś | TS na `Float64Array` | WASM, gotowy bufor | WASM + pakowanie obiektów |
| ------------------------------------- | ------: | -------------------: | -----------------: | ------------------------: |
| culling, 5k (zmiana viewportu)        |     419 |                  104 |                 99 |                       150 |
| culling, 20k                          |   1 842 |                  427 |                404 |                       623 |
| `topmostHit`, 5k                      |     114 |                   81 |                 54 |                         — |
| `topmostHit`, 20k                     |     482 |                  359 |                266 |                         — |
| routing 2 500 konektorów (orthogonal) |   5 507 |                1 220 |              2 676 |      3 438 (z `number[]`) |
| routing 10 000 konektorów             |  22 005 |                4 857 |             10 567 |     13 809 (z `number[]`) |

Wnioski:

1. **Zysk daje układ danych, nie WASM.** Culling na płaskim buforze jest 4× szybszy niż dziś — i tak samo szybki w TS
   jak w WASM. Routing w TS na płaskich buforach jest **2× szybszy niż w WASM** (`sin`/`cos`/`hypot` w Rust na wasm32
   to programowy libm, w V8 — natywne).
2. WASM wygrywa tylko `topmostHit` (1,35–1,5× względem TS flat), ale aplikacja nie używa go w pętli per zdarzenie
   (hit testing wskaźnika robi Konva; `hitTestBox` jest wołany punktowo w `editor-commands.ts`). Zysk: ~27 µs.
3. Pakowanie obiektów ze store'a do pamięci WASM przy każdym wywołaniu zjada część zysku (150 vs 99 µs) — WASM ma sens
   wyłącznie z trwałym indeksem sceny, a ten sam indeks w TS daje ten sam efekt bez toolchainu Rust.
4. Skala problemu jest mała: przy 5k elementów culling kosztuje dziś ~0,42 ms na zdarzenie viewportu (~2,5% klatki
   60 fps), snap ~0,03 ms. Routing wszystkich konektorów nie jest gorącą ścieżką — `syncConnectors` i drag liczą tylko
   konektory podpięte do zmienionych elementów, a `ConnectorNode` tylko zamontowane (po cullingu).

#### Rekomendowana ścieżka zamiast WASM (do decyzji, osobny krok)

- Trwały, przyrostowo aktualizowany indeks sceny w TS (`Float64Array` + ID) dla `elements-layer.tsx` — dziś przy
  każdym zdarzeniu viewportu budowane są obiekty `{ id, box }` dla całej sceny (`visibleElementIds`).
- Opcjonalnie siatka/R-tree w tym indeksie (culling i marquee O(widoczne) zamiast O(n)).
- `element-drag.ts`: pętla `Object.values(elements)` + `isAttachedTo` przy każdym ruchu — przygotować listę
  podpiętych konektorów raz na starcie dragu.
- Profil w przeglądarce przed i po, żeby potwierdzić, że to (a nie Konva/React) dominuje klatkę.

#### Optymalizacja w TS — krok 1 wykonany (2026-12-07)

- [x] Gorące funkcje bez pośrednich alokacji, z identycznymi wynikami: `boundingRect`, `cullTargets`, `idsInRect`,
      `hitTestBox`, `snapToElements`, `resolveConnector`, routing `orthogonal`. Testy zgodności ze starymi
      implementacjami na losowych scenach (`src/hot-paths.parity.test.ts`, wyniki identyczne, nie tylko w tolerancji).
- [x] `SceneIndex` (płaski `Float64Array` z granicami, budowany raz na zmianę sceny) w `elements-layer.tsx` — przy
      zdarzeniu viewportu już nie budujemy obiektów `{ id, box }` dla całej sceny.
- [x] `element-drag.ts`: konektory podpięte do przeciąganych elementów zbierane raz na starcie dragu.
- [ ] Profil w przeglądarce przed/po (potwierdzenie, że silnik, a nie Konva/React, był istotny w klatce).
- [ ] Opcjonalnie: przyrostowa aktualizacja indeksu lub siatka (O(widoczne)); `SceneIndex` w marquee (`select-tool.ts`).

Średnia w µs (`pnpm --filter @board/canvas-engine bench`, M1 Max, Node 24):

| Ścieżka                                        | 5k przed | 5k po | 20k przed | 20k po |
| ---------------------------------------------- | -------: | ----: | --------: | -----: |
| zdarzenie viewportu (dziś: budowa + culling)   |      519 |    33 |     2 114 |    126 |
| `cullTargets` (gotowe obiekty)                 |      390 |   119 |     1 497 |    481 |
| `SceneIndex.from` (raz na zmianę sceny)        |        — |   161 |         — |    865 |
| `idsInRect`                                    |      365 |    95 |     1 411 |    439 |
| `snapToElements` (~190 kandydatów)             |       33 |     5 |        30 |      5 |
| routing wszystkich konektorów (2 500 / 10 000) |    6 734 | 1 564 |    26 024 |  6 382 |
| `topmostHit`                                   |      120 |   117 |       491 |    489 |

### W1 – ADR i decyzje

- [ ] `docs/adr/ADR-021-canvas-engine-wasm.md`: kontekst (wyniki W0), decyzja, alternatywy (TS + R-tree, Web Worker,
      AssemblyScript), konsekwencje (toolchain Rust w CI i Dockerze, async init, rozmiar bundla).
- [ ] Decyzje do akceptacji:
  - **D-W1 Narzędzia:** `cargo` + `wasm-bindgen-cli` (bez `wasm-pack`, który nie jest zainstalowany i jest słabo
    utrzymywany) + `wasm-opt` (binaryen) do minifikacji. Target `wasm32-unknown-unknown` (`rustup target add`).
  - **D-W2 Artefakt:** budowany w CI/Dockerze (wymaga etapu Rust w `apps/web/Dockerfile`) **albo** commitowany
    prebuilt `.wasm` (prostszy Docker, ryzyko rozjazdu). Rekomendacja: budowany, z cache `target/` w Turbo.
  - **D-W3 Inicjalizacja:** WASM jest async. Fasada eksportuje `initCanvasEngine(): Promise<void>`; edytor jest i tak
    lazy/client-only, więc init odbywa się w loaderze chunku canvasu przed pierwszym renderem Stage. Wywołanie funkcji
    przed initem → fallback na implementację TS (nie wyjątek), żeby SSR/eksport/testy działały.
  - **D-W4 Granica danych:** funkcje wsadowe przyjmują struct-of-arrays (`Float64Array` z `x,y,w,h,rot` + `Uint8Array`
    z kształtem); ID elementów nie przechodzą przez granicę — wynik to indeksy (`Uint32Array`), fasada mapuje je na ID.
- [ ] Aktualizacja AGENTS.md (sekcja shared packages, toolchain), `docs/ARCHITECTURE.md`, `IMPLEMENTATION_PLAN.md`
      (nowa faza), `PROGRESS.md`.

### W2 – Szkielet crate'a i integracja buildu

- [ ] `packages/canvas-engine/rust/` — crate `board_canvas_engine` (`crate-type = ["cdylib", "rlib"]`), `wasm-bindgen`,
      bez `std`-owych zależności od systemu; `rust-toolchain.toml` z przypiętą wersją i targetem wasm32.
- [ ] Skrypt `build:wasm` (cargo build --release → wasm-bindgen --target web → wasm-opt -O3) generujący do
      `src/wasm/` (git-ignored); `build` pakietu = `build:wasm` + `tsc`. Wpisy `outputs`/`inputs` w `turbo.json`.
- [ ] ESM: wygenerowany glue z `--target web` jest ESM — import z rozszerzeniem `.js`; plik `.wasm` ładowany przez
      `new URL('./canvas_engine_bg.wasm', import.meta.url)` (działa w Vite dev, build i w Vitest/Node).
- [ ] Vite (`apps/web/vite.config.ts`): sprawdzić obsługę asset `.wasm` w dev i w SSR build (`ssr.noExternal`) —
      moduł WASM nie może się inicjalizować na serwerze.
- [ ] CI: `dtolnay/rust-toolchain` (lub rustup) + cache, `cargo fmt --check`, `cargo clippy -D warnings`, `cargo test`.
- [ ] Docker: etap `rust` w `apps/web/Dockerfile`; po zmianie — `up --build --renew-anon-volumes` (anon volumes).
- [ ] Fasada: `src/index.ts` bez zmian w eksportach; nowy `src/runtime.ts` z `initCanvasEngine()` i przełącznikiem
      WASM/TS. Testy: wszystkie 129 testów zielone w obu trybach (`CANVAS_ENGINE_IMPL=ts|wasm` w Vitest).

### W3 – Rdzeń geometrii (fundament dla reszty)

Kolejność według zależności między modułami (Rust: moduły w crate, typy `Point`/`Rect`/`Box` jako `#[derive(Copy)]`):

- [ ] `types`, `geometry` (rotatePoint, toLocal, boundingRect, unionRects …), `viewport` (worldToScreen, zoomAt,
      zoomToFit …), `transform`, `polyline`, `flowchart`.
- [ ] Funkcje skalarne eksportowane z Rust tylko wewnętrznie (rlib) — **fasada TS dla pojedynczych wywołań zostaje na
      implementacji TS**, chyba że W0 pokazał zysk. Rust potrzebuje ich jako fundamentu dla wsadowych ścieżek W4.
- [ ] Testy jednostkowe w Rust (`cargo test`) przeniesione 1:1 z `*.test.ts` + testy parzystości TS-vs-WASM
      (`fast-check` — nowa devDependency, sprawdzić wersję/engines przed dodaniem).

### W4 – Gorące ścieżki wsadowe (główny zysk)

- [ ] `scene`: `cull_targets(buf, region) -> Uint32Array`, `grid_lines`.
- [ ] `hit-test`: `ids_in_rect`, `topmost_hit`, `hit_test_box` dla wszystkich `HitShape` (rect, ellipse, diamond,
      triangle, terminator, parallelogram, preparation) z rotacją.
- [ ] `snapping`: `snap_to_elements`, `snap_rect_to_grid` (zwraca guides jako płaski bufor).
- [ ] **Stan po stronie WASM:** `SceneIndex` (klasa `wasm-bindgen`) trzymający bufor boxów, aktualizowany
      przyrostowo z Zustand (`upsert(index, box)`, `remove(index)`), żeby nie kopiować całej sceny w każdej klatce.
      Opcjonalnie R-tree/grid hash (np. crate `rstar` — sprawdzić licencję i rozmiar) dla culling/hit-test O(log n).
- [ ] Integracja w `apps/web`: `elements-layer.tsx`, `select-tool.ts`, `element-drag.ts` używają `SceneIndex`
      przez fasadę; synchronizacja indeksu w `features/canvas/stores` (jedno miejsce, nie w komponentach).
- [ ] Benchmark W0 powtórzony; wynik w `PROGRESS.md`. Moduł bez zysku → zostaje TS (zasada 4).

### W5 – Konektory i layouty

- [ ] `connector` (anchorPoint, connectorRoute z routingiem orthogonal/curved/straight, selfLoopRoute,
      resolveConnector), `connector-path` (trimPolyline, labelPosition, nearestLabelSlot), `arrowheads`.
      Wsadowe `route_connectors(buf)` dla wszystkich konektorów po zmianie sceny.
- [ ] `entity`, `uml-class`, `lifeline`, `pool`, `next-step`, `align` — przepisywać tylko, jeśli są używane w pętlach
      (inaczej zostają TS; layouty zależą od pomiaru tekstu po stronie przeglądarki).
- [ ] **`ordering` zostaje w TS**: operuje na stringach (fractional-indexing, porównanie po code unit) — przejście
      granicy kosztuje więcej niż sama operacja, a zgodność kluczy z backendem (ADR-010) jest krytyczna.

### W6 – Domknięcie

- [ ] Usunięcie implementacji TS dla modułów w pełni przeniesionych **albo** świadome zostawienie jej jako fallback
      (decyzja w ADR-021; rekomendacja: zostawić fallback dla init-failure i SSR).
- [ ] Rozmiar bundla: budżet `.wasm` (np. ≤ 150 kB po `wasm-opt`, gzip), sprawdzenie w CI.
- [ ] Pełny zestaw: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build`, `cargo test`,
      `pnpm --filter @board/web test:e2e`, `test:e2e:stack` na stacku Compose; ręczny test tablicy 5k elementów.
- [ ] README (wymagania: Rust toolchain), AGENTS.md (komendy, gotchas WASM), `PROGRESS.md`, checklista planu.

## 3. Ryzyka

| Ryzyko                                                | Wpływ  | Mitygacja                                                   |
| ----------------------------------------------------- | ------ | ----------------------------------------------------------- |
| Koszt granicy JS↔WASM zjada zysk                      | Wysoki | Bramka W0, API wsadowe na typed arrays, `SceneIndex` w WASM |
| Wąskie gardło to Konva/React, nie geometria           | Wysoki | Profil w W0 przed jakimkolwiek kodem Rust                   |
| Różnice numeryczne (f64, `atan2`, kolejność operacji) | Średni | Testy parzystości z tolerancją, te same wzory co w TS       |
| Async init w synchronicznym API / SSR                 | Średni | `initCanvasEngine()` w lazy chunku + fallback TS            |
| Toolchain Rust w CI, Dockerze i u innych deweloperów  | Średni | `rust-toolchain.toml`, etap w Dockerfile, cache Turbo       |
| Vite/TanStack Start + `.wasm` w dev/SSR build         | Średni | Weryfikacja w W2 przed przepisywaniem logiki                |
| Dwie implementacje do utrzymania w trakcie migracji   | Średni | Testy parzystości w CI; ograniczony czas trwania W3–W5      |

## 4. Następny krok

W0 zakończone: bramka niespełniona; wybrana optymalizacja w TS (krok 1 wykonany, patrz „Optymalizacja w TS”). Dalej: profil w przeglądarce.
