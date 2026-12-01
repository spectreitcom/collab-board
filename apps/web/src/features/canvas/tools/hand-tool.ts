import type { Point } from '@board/canvas-engine';

import { IDLE, useToolStore, useViewportStore } from '../stores';
import type { CanvasTool } from './types';

/** Last pointer position of the current pan; kept out of the stores so moves do not wake every subscriber. */
let last: Point | null = null;

export const handTool: CanvasTool = {
  id: 'hand',
  cursor: 'grab',
  onPointerDown(ctx) {
    last = ctx.screen;
    useToolStore.getState().setInteraction({ mode: 'PANNING' });
  },
  onPointerMove(ctx) {
    if (!last || useToolStore.getState().interaction.mode !== 'PANNING') return;
    useViewportStore.getState().pan({ x: ctx.screen.x - last.x, y: ctx.screen.y - last.y });
    last = ctx.screen;
  },
  onPointerUp() {
    last = null;
    const { interaction, setInteraction } = useToolStore.getState();
    if (interaction.mode === 'PANNING') setInteraction(IDLE);
  },
};
