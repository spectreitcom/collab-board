import type { FreehandTool } from '@board/contracts';
import { FREEHAND_MAX_POINTS } from '@board/contracts';
import { simplifyPolyline } from '@board/canvas-engine';

import { addFreehand } from '../model/editor-commands';
import { IDLE, type ToolId, useToolStore, useViewportStore } from '../stores';
import type { CanvasTool } from './types';

/** Points closer than this (screen px) to the previous one are skipped while drawing. */
const MIN_STEP_PX = 1.5;
/** Simplification tolerance (screen px). */
const SIMPLIFY_PX = 0.6;

/** Pen and highlighter (spec 24: PenTool). The tool stays active, so several strokes can be drawn in a row. */
export function freehandTool(id: ToolId, tool: FreehandTool): CanvasTool {
  return {
    id,
    cursor: 'crosshair',
    onPointerDown(ctx) {
      useToolStore.getState().setInteraction({ mode: 'DRAWING_PATH', tool, points: [ctx.world] });
    },
    onPointerMove(ctx) {
      const { interaction, setInteraction } = useToolStore.getState();
      if (interaction.mode !== 'DRAWING_PATH') return;
      const last = interaction.points[interaction.points.length - 1]!;
      const zoom = useViewportStore.getState().viewport.zoom;
      if (Math.hypot(ctx.world.x - last.x, ctx.world.y - last.y) * zoom < MIN_STEP_PX) return;
      if (interaction.points.length >= FREEHAND_MAX_POINTS) return;
      setInteraction({ ...interaction, points: [...interaction.points, ctx.world] });
    },
    onPointerUp() {
      const { interaction, setInteraction } = useToolStore.getState();
      if (interaction.mode !== 'DRAWING_PATH') return;
      setInteraction(IDLE);
      const zoom = useViewportStore.getState().viewport.zoom;
      addFreehand(simplifyPolyline(interaction.points, SIMPLIFY_PX / zoom), tool);
    },
  };
}
