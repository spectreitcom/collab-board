import { rectFromPoints } from '@board/canvas-engine';

import { addFrame } from '../model/editor-commands';
import { DEFAULT_FRAME_SIZE, DEFAULT_POOL_SIZE } from '../model/element-model';
import type { ToolId } from '../stores';
import { IDLE, useToolStore, useViewportStore } from '../stores';
import type { CanvasTool } from './types';

const CLICK_TOLERANCE = 4;

/**
 * Frame tool (spec 24 FrameTool): dragging draws a frame, a click places one of the default size. Elements under
 * the new frame become its members. The pool tool (spec 8b.5) does the same with a two-lane pool.
 */
function containerTool(
  id: ToolId,
  size: { width: number; height: number },
  pool: boolean,
): CanvasTool {
  return {
    id,
    cursor: 'crosshair',
    onPointerDown(ctx) {
      useToolStore.getState().setInteraction({
        mode: 'DRAWING',
        elementType: 'FRAME',
        origin: ctx.world,
        current: ctx.world,
      });
    },
    onPointerMove(ctx) {
      const { interaction, setInteraction } = useToolStore.getState();
      if (interaction.mode !== 'DRAWING') return;
      setInteraction({ ...interaction, current: ctx.world });
    },
    onPointerUp(ctx) {
      const tools = useToolStore.getState();
      const { interaction } = tools;
      if (interaction.mode !== 'DRAWING') return;
      const zoom = useViewportStore.getState().viewport.zoom;
      let rect = rectFromPoints(interaction.origin, ctx.world);
      if (Math.max(rect.width, rect.height) * zoom < CLICK_TOLERANCE) {
        rect = {
          x: interaction.origin.x - size.width / 2,
          y: interaction.origin.y - size.height / 2,
          ...size,
        };
      }
      addFrame(rect, pool);
      tools.setTool('select');
      tools.setInteraction(IDLE);
    },
  };
}

export const frameTool = containerTool('frame', DEFAULT_FRAME_SIZE, false);
export const poolTool = containerTool('bpmn-pool', DEFAULT_POOL_SIZE, true);
