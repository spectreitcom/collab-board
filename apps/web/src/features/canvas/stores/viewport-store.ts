import {
  DEFAULT_ZOOM_LIMITS,
  IDENTITY_VIEWPORT,
  panBy,
  type Point,
  type Rect,
  type Size,
  type Viewport,
  zoomAt,
  zoomBy,
  zoomToFit,
} from '@board/canvas-engine';
import { create } from 'zustand';

export const ZOOM_LIMITS = DEFAULT_ZOOM_LIMITS;
const ZOOM_STEP = 1.25;

interface ViewportState {
  viewport: Viewport;
  /** Size of the canvas element in CSS pixels. */
  screen: Size;
  setScreen: (screen: Size) => void;
  setViewport: (viewport: Viewport) => void;
  pan: (delta: Point) => void;
  /** Multiplies the zoom by `factor`, keeping the world point under `anchor` (screen px) fixed. */
  zoomAtPoint: (anchor: Point, factor: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  fit: (content: Rect | null) => void;
  reset: () => void;
}

export const useViewportStore = create<ViewportState>()((set, get) => ({
  viewport: IDENTITY_VIEWPORT,
  screen: { width: 0, height: 0 },
  setScreen: (screen) => set({ screen }),
  setViewport: (viewport) => set({ viewport }),
  pan: (delta) => set({ viewport: panBy(get().viewport, delta) }),
  zoomAtPoint: (anchor, factor) => {
    const { viewport } = get();
    set({ viewport: zoomAt(viewport, anchor, viewport.zoom * factor, ZOOM_LIMITS) });
  },
  zoomIn: () => set({ viewport: zoomBy(get().viewport, get().screen, ZOOM_STEP, ZOOM_LIMITS) }),
  zoomOut: () =>
    set({ viewport: zoomBy(get().viewport, get().screen, 1 / ZOOM_STEP, ZOOM_LIMITS) }),
  resetZoom: () => {
    const { viewport, screen } = get();
    set({ viewport: zoomBy(viewport, screen, 1 / viewport.zoom, ZOOM_LIMITS) });
  },
  fit: (content) => {
    const { screen } = get();
    if (!content) {
      set({ viewport: IDENTITY_VIEWPORT });
      return;
    }
    set({ viewport: zoomToFit(content, screen, { padding: 64, limits: ZOOM_LIMITS }) });
  },
  reset: () => set({ viewport: IDENTITY_VIEWPORT }),
}));
