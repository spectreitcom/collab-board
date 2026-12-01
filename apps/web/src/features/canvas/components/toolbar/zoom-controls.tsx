import { Maximize, Minus, Plus } from 'lucide-react';
import type * as React from 'react';

import { zoomToContent } from '../../model/editor-commands';
import { useViewportStore } from '../../stores';

/** Mouse clicks keep focus on the canvas, so Space still pans afterwards. */
const keepFocus = (event: React.PointerEvent) => event.preventDefault();

const buttonClass =
  'grid size-8 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50';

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
