# ADR-006 – Konva.js as Canvas Rendering Engine

- **Status:** Accepted — implemented in Phase 4
- **Date:** 2026-12-01

## Context

The editor needs an infinite canvas with hundreds to thousands of shapes, selection, transformation handles, layering and
export to PNG, while integrating with React state. The specification requires Konva.js with React Konva.

## Decision

- Render with **Konva 10 + React Konva 19** inside the client-only canvas feature (never during SSR).
- Separate Konva layers for grid, elements, selection/transformer and overlays (remote cursors, previews) so that frequent
  updates repaint only what changed (spec section 23).
- Keep geometry, coordinate transforms, hit testing, snapping and ordering in the framework-independent
  `@board/canvas-engine` package (already contains the viewport transforms `screen = world * zoom + viewport`).
- Editor state lives in Zustand stores (ADR-011); React Konva components render from that state.
- PNG export uses Konva's stage export on the client.

## Implementation notes (Phase 4)

- Stage layers: grid (listening off, a single shape drawing only the visible lines with adaptive spacing), elements,
  and selection (Konva `Transformer` plus marquee/drawing previews). Connectors, collaboration (remote cursors) and a
  separate background layer from spec section 23 are added with the features that need them.
- The stage never exceeds the screen: `x`, `y` and `scale` come from the viewport store (`screen = world · zoom +
viewport`); wheel zooms around the cursor, Ctrl/⌘ + wheel (pinch) zooms faster, horizontal or Shift + wheel pans.
- Elements are Konva groups at `(x, y)` with `rotation` around the top-left corner (the `Box` convention of
  `@board/canvas-engine`); shapes are drawn in local coordinates. Transparent fills use `rgba(0,0,0,0)` so the whole
  shape stays clickable.
- Resizing and rotating use Konva's `Transformer` (`keepRatio` off — Shift keeps the ratio, Alt scales from the centre;
  rotation snaps every 45° within 5°). `constrainTransformBox` stops at the type minimum size, `applyScale` folds the
  scale back into width/height on transform end.
- Hit testing for pointer events is Konva's; `@board/canvas-engine` provides geometric hit tests (rectangle, ellipse,
  diamond, triangle, rotation-aware) for marquee selection and future server-side checks.
- **Element ordering (decision D4):** fractional order keys (`fractional-indexing` 4.0.0, CC0) compared by code unit with
  the id as tie-breaker; `reorder` (front/back/forward/backward) assigns new keys only to moved elements and rebalances
  all keys when neighbours collide or a key would exceed 32 characters. Persisting order changes is part of ADR-010
  (Phase 5).
- Text is edited in an HTML `textarea` overlay positioned with `worldToScreen` (accessible, native IME/spell-check).
- The canvas bitmap is mirrored by a visually hidden list ("Board elements") for screen readers.

## Alternatives

- **Raw Canvas 2D** — maximum control, but hit testing, transformers and events would be rebuilt by hand.
- **SVG / DOM** — simpler styling, but degrades with many elements.
- **PixiJS (WebGL)** — faster for very large scenes, but weaker for editor interactions and text; not in the specification.

## Consequences

- Fast development of editor interactions with built-in transformers and events.
- Performance work needed for large boards: viewport culling, `listening: false` on static nodes, batched draws.
- The canvas must be loaded client-side only (lazy import) to keep SSR safe.
