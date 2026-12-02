import {
  IDENTITY_VIEWPORT,
  panBy,
  type Point,
  type Rect,
  type Size,
  type Viewport,
  visibleWorldRect,
  zoomAt,
  zoomToFit,
} from '@board/canvas-engine';
import { create } from 'zustand';

/** The map never zooms in past 100 % when fitting, so small maps are not blown up. */
const FIT_LIMITS = { min: 0.1, max: 1 };
const FIT_PADDING = 64;
/** Margin (screen px) kept between a topic brought into view and the screen edge. */
const REVEAL_MARGIN = 48;

interface MapViewportState {
  viewport: Viewport;
  screen: Size;
  setScreen: (screen: Size) => void;
  pan: (delta: Point) => void;
  zoomAtPoint: (anchor: Point, factor: number) => void;
  /** Fits and centres `bounds` (world) on the screen. */
  fit: (bounds: Rect) => void;
  /** Centres a world rectangle, keeping the zoom (Home). */
  centre: (rect: Rect) => void;
  /** Pans just enough to bring a world rectangle on screen (keyboard navigation). */
  reveal: (rect: Rect) => void;
  reset: () => void;
}

/** Viewport of the map view (pan and zoom), using the canvas engine's viewport helpers. */
export const useMapViewportStore = create<MapViewportState>()((set, get) => ({
  viewport: IDENTITY_VIEWPORT,
  screen: { width: 0, height: 0 },
  setScreen: (screen) => set({ screen }),
  pan: (delta) => set({ viewport: panBy(get().viewport, delta) }),
  zoomAtPoint: (anchor, factor) => {
    const { viewport } = get();
    set({ viewport: zoomAt(viewport, anchor, viewport.zoom * factor) });
  },
  fit: (bounds) =>
    set({
      viewport: zoomToFit(bounds, get().screen, { padding: FIT_PADDING, limits: FIT_LIMITS }),
    }),
  centre: (rect) => {
    const { viewport, screen } = get();
    set({
      viewport: {
        zoom: viewport.zoom,
        x: screen.width / 2 - (rect.x + rect.width / 2) * viewport.zoom,
        y: screen.height / 2 - (rect.y + rect.height / 2) * viewport.zoom,
      },
    });
  },
  reveal: (rect) => {
    const { viewport, screen } = get();
    const view = visibleWorldRect(viewport, screen);
    const margin = REVEAL_MARGIN / viewport.zoom;
    const shift = (start: number, size: number, viewStart: number, viewSize: number) => {
      if (size + margin * 2 > viewSize) return viewStart + viewSize / 2 - (start + size / 2);
      if (start - margin < viewStart) return viewStart - (start - margin);
      if (start + size + margin > viewStart + viewSize)
        return viewStart + viewSize - (start + size + margin);
      return 0;
    };
    const dx = shift(rect.x, rect.width, view.x, view.width);
    const dy = shift(rect.y, rect.height, view.y, view.height);
    if (dx !== 0 || dy !== 0) {
      set({ viewport: panBy(viewport, { x: dx * viewport.zoom, y: dy * viewport.zoom }) });
    }
  },
  reset: () => set({ viewport: IDENTITY_VIEWPORT, screen: { width: 0, height: 0 } }),
}));
