import type { SnapGuide } from '@board/canvas-engine';
import { create } from 'zustand';

/** Grid spacing in world units: the background grid and snap-to-grid use the same lines. */
export const GRID_SIZE = 24;
const SNAP_KEY = 'board.snapToGrid';
const MINIMAP_KEY = 'board.minimap';

function stored(key: string): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function store(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, value ? '1' : '0');
  } catch {
    // Storage unavailable (private mode): the setting lasts for the session.
  }
}

interface SnapState {
  /** Moving snaps to the grid instead of to other elements (spec 23 "Snap to grid"); remembered per browser. */
  snapToGrid: boolean;
  /** The minimap is shown (spec 23); remembered per browser. */
  minimap: boolean;
  /** Alignment guides shown while dragging (spec 23 "Alignment guides"). */
  guides: readonly SnapGuide[];
  setSnapToGrid: (enabled: boolean) => void;
  setMinimap: (open: boolean) => void;
  setGuides: (guides: readonly SnapGuide[]) => void;
}

/** View options and snapping state of the editor. */
export const useSnapStore = create<SnapState>()((set, get) => ({
  snapToGrid: stored(SNAP_KEY),
  minimap: stored(MINIMAP_KEY),
  guides: [],
  setSnapToGrid: (snapToGrid) => {
    store(SNAP_KEY, snapToGrid);
    set({ snapToGrid });
  },
  setMinimap: (minimap) => {
    store(MINIMAP_KEY, minimap);
    set({ minimap });
  },
  setGuides: (guides) => {
    if (guides.length === 0 && get().guides.length === 0) return;
    set({ guides });
  },
}));
