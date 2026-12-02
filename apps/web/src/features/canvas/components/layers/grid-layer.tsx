import { gridLines, gridSpacing, visibleWorldRect } from '@board/canvas-engine';
import { memo } from 'react';
import { Layer, Shape } from 'react-konva';

import { GRID_SIZE, useViewportStore } from '../../stores';

const GRID_BASE = GRID_SIZE;
const GRID_COLOR = 'rgba(100, 116, 139, 0.16)';

/** Grid drawn only for the visible world area — the canvas itself is never larger than the screen. */
export const GridLayer = memo(function GridLayer() {
  const viewport = useViewportStore((s) => s.viewport);
  const screen = useViewportStore((s) => s.screen);
  const view = visibleWorldRect(viewport, screen);
  const { vertical, horizontal } = gridLines(view, gridSpacing(viewport.zoom, GRID_BASE));

  return (
    <Layer listening={false}>
      <Shape
        perfectDrawEnabled={false}
        sceneFunc={(context) => {
          context.beginPath();
          for (const x of vertical) {
            context.moveTo(x, view.y);
            context.lineTo(x, view.y + view.height);
          }
          for (const y of horizontal) {
            context.moveTo(view.x, y);
            context.lineTo(view.x + view.width, y);
          }
          context.setAttr('strokeStyle', GRID_COLOR);
          context.setAttr('lineWidth', 1 / viewport.zoom);
          context.stroke();
        }}
      />
    </Layer>
  );
});
