# ADR-011 – Frontend State Management

- **Status:** Accepted — implemented in Phase 4
- **Date:** 2026-12-01

## Context

The board editor changes state on every pointer move (dragging, panning, zooming, drawing) and must stay at about
60 FPS with hundreds of elements. Server data (user, workspaces, board metadata, later the canvas snapshot) needs
caching, SSR hydration and invalidation. The specification (section 22) requires TanStack Query for server state,
Zustand for interactive editor state, separate stores, and no two competing editable canvas models.

## Decision

- **TanStack Query** keeps server state: session, workspaces, members, board lists and board metadata (query factories in
  each feature's `queries.ts`). From Phase 5 it also loads the initial canvas snapshot.
- **Zustand 5 + Immer** keeps editor state in `features/canvas/stores`, one store per concern:
  - `useCanvasStore` — the editor model: elements by id, the derived bottom-to-top `order`, and the session
    (`boardId`, `userId`, `canEdit`). After the snapshot loads (Phase 5) this store is the only editable canvas model.
  - `useViewportStore` — viewport (`x`, `y`, `zoom`) and canvas size.
  - `useSelectionStore` — selected ids.
  - `useToolStore` — active tool, Space-to-pan and the **interaction state machine** (`IDLE`, `SELECTING`, `PANNING`,
    `DRAGGING`, `TRANSFORMING`, `DRAWING`, `EDITING_TEXT`).
  - History, clipboard and collaboration stores are added with undo/redo (Phase 6b), copy/paste and real-time
    collaboration (Phase 6).
- **Changes go through editor commands** (`model/editor-commands.ts`): shortcuts, tools and the properties panel call
  them, so read-only boards, locked elements and contract limits (`normalizeBox`) are enforced in one place. Tools
  (`tools/`) implement the `CanvasTool` contract from spec section 24 and own the interaction transitions.
- **Rendering performance rules:**
  - Element components subscribe to their own record (`s.elements[id]`) and are memoized; layers are memoized, so a
    viewport change re-renders only the stage, the grid and the controls.
  - High-frequency gestures do not write to the stores on every move: Konva drags nodes natively and the other selected
    nodes are moved imperatively, with one store update on drag end; the pan position lives in the hand tool.
  - Viewport culling uses tiled regions (`cullRegion` in `@board/canvas-engine`); the elements layer re-renders on
    pan/zoom only when the set of visible elements changes.
- Stores are module singletons, reset when the editor mounts and unmounts (`resetEditorStores`). The editor is
  client-only (lazy import inside `ClientOnly`), so no store is touched during SSR.

## Alternatives

- **Redux Toolkit** — mature tooling, but more boilerplate and no advantage for high-frequency local state.
- **One editor store** — simpler wiring, but every change wakes every subscriber; the specification asks for separate stores.
- **Canvas state in TanStack Query** — would create a second editable model competing with Zustand; rejected by the
  specification.
- **React state/context** — re-renders whole subtrees on every pointer move.

## Consequences

- Measured with 512 elements (Playwright, `requestAnimationFrame`): 60 FPS for pan, wheel zoom and drag on production
  images; 57–60 FPS on the development server (`docs/PROGRESS.md`).
- Imperative node updates during drags must be reconciled with the store at gesture end; future collaboration code
  (Phase 6) must apply remote changes through the same store actions.
- Selector discipline matters: new components must select narrowly (or use `useShallow`) to keep the editor smooth.
