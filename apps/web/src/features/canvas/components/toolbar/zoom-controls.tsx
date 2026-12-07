import { cn } from '@board/ui/lib/utils';
import { Grid3x3, Map as MapIcon, Maximize, Minus, Plus } from 'lucide-react';
import type * as React from 'react';
import type { ReactNode } from 'react';

import { zoomToContent } from '../../model/editor-commands';
import { useSnapStore, useViewportStore } from '../../stores';
import { Minimap } from '../editor/minimap';

/** Mouse clicks keep focus on the canvas, so Space still pans afterwards. */
const keepFocus = (event: React.PointerEvent) => event.preventDefault();

const buttonClass =
  'grid size-8 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50';

/** Bottom-right view controls (spec 26): minimap, snap to grid and zoom; `extra` adds buttons to the view options. */
export function ViewControls({ extra }: { extra?: ReactNode } = {}) {
  const minimap = useSnapStore((s) => s.minimap);
  const setMinimap = useSnapStore((s) => s.setMinimap);
  const snapToGrid = useSnapStore((s) => s.snapToGrid);
  return (
    <div className="flex flex-col items-end gap-2">
      {minimap ? (
        <div className="rounded-xl border bg-background p-1 shadow-sm">
          <Minimap />
        </div>
      ) : null}
      <div className="flex items-center gap-2">
        <div
          role="group"
          aria-label="View options"
          className="flex items-center gap-0.5 rounded-xl border bg-background p-1 shadow-sm"
        >
          <button
            type="button"
            onPointerDown={keepFocus}
            className={cn(buttonClass, minimap && 'text-primary')}
            aria-label="Minimap"
            aria-pressed={minimap}
            title={minimap ? 'Hide minimap' : 'Show minimap'}
            onClick={() => setMinimap(!minimap)}
          >
            <MapIcon className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            onPointerDown={keepFocus}
            className={cn(buttonClass, snapToGrid && 'bg-primary/10 text-primary')}
            aria-label="Snap to grid"
            aria-pressed={snapToGrid}
            title={
              snapToGrid
                ? 'Snapping to the grid (click to snap to elements)'
                : 'Snapping to elements (click to snap to the grid)'
            }
            onClick={() => useSnapStore.getState().setSnapToGrid(!snapToGrid)}
          >
            <Grid3x3 className="size-4" aria-hidden />
          </button>
          {extra}
        </div>
        <ZoomControls />
      </div>
    </div>
  );
}

export function ZoomControls() {
  const zoom = useViewportStore((s) => s.viewport.zoom);
  const { zoomIn, zoomOut, resetZoom } = useViewportStore.getState();

  return (
    <div
      role="group"
      aria-label="Zoom"
      className="flex items-center gap-0.5 rounded-xl border bg-background p-1 shadow-sm"
    >
      <button
        type="button"
        onPointerDown={keepFocus}
        className={buttonClass}
        aria-label="Zoom out"
        title="Zoom out (Ctrl −)"
        onClick={zoomOut}
      >
        <Minus className="size-4" aria-hidden />
      </button>
      <button
        type="button"
        onPointerDown={keepFocus}
        className="h-8 min-w-14 rounded-md px-2 text-xs font-medium tabular-nums outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"
        aria-label={`Zoom ${Math.round(zoom * 100)}%, reset to 100%`}
        title="Reset zoom (Ctrl 0)"
        onClick={resetZoom}
      >
        {Math.round(zoom * 100)}%
      </button>
      <button
        type="button"
        onPointerDown={keepFocus}
        className={buttonClass}
        aria-label="Zoom in"
        title="Zoom in (Ctrl +)"
        onClick={zoomIn}
      >
        <Plus className="size-4" aria-hidden />
      </button>
      <button
        type="button"
        onPointerDown={keepFocus}
        className={buttonClass}
        aria-label="Zoom to fit"
        title="Zoom to fit (Shift 1)"
        onClick={zoomToContent}
      >
        <Maximize className="size-4" aria-hidden />
      </button>
    </div>
  );
}
