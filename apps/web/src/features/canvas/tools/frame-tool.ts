import { rectFromPoints } from '@board/canvas-engine';

import { addFrame } from '../model/editor-commands';
import { DEFAULT_FRAME_SIZE } from '../model/element-model';
import { IDLE, useToolStore, useViewportStore } from '../stores';
import type { CanvasTool } from './types';

const CLICK_TOLERANCE = 4;

/**
 * Frame tool (spec 24 FrameTool): dragging draws a frame, a click places one of the default size. Elements under
 * the new frame become its members.
 */
export const frameTool: CanvasTool = {
  id: 'frame',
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
        x: interaction.origin.x - DEFAULT_FRAME_SIZE.width / 2,
        y: interaction.origin.y - DEFAULT_FRAME_SIZE.height / 2,
        ...DEFAULT_FRAME_SIZE,
      };
    }
    addFrame(rect);
    tools.setTool('select');
    tools.setInteraction(IDLE);
  },
};
