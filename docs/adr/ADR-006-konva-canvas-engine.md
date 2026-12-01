# ADR-006 – Konva.js as Canvas Rendering Engine

- **Status:** Accepted (implementation in Phase 4)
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

## Alternatives

- **Raw Canvas 2D** — maximum control, but hit testing, transformers and events would be rebuilt by hand.
- **SVG / DOM** — simpler styling, but degrades with many elements.
- **PixiJS (WebGL)** — faster for very large scenes, but weaker for editor interactions and text; not in the specification.

## Consequences

- Fast development of editor interactions with built-in transformers and events.
- Performance work needed for large boards: viewport culling, `listening: false` on static nodes, batched draws.
- The canvas must be loaded client-side only (lazy import) to keep SSR safe.
