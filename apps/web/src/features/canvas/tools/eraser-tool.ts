import { eraseStrokesAt } from '../model/editor-commands';
import { IDLE, useToolStore, useViewportStore } from '../stores';
import type { CanvasTool, ToolContext } from './types';

/** Eraser radius in screen pixels. */
const RADIUS_PX = 8;

function erase(ctx: ToolContext) {
  eraseStrokesAt(ctx.world, RADIUS_PX / useViewportStore.getState().viewport.zoom);
}

/** Removes whole pen and highlighter strokes it touches (spec 24: EraserTool). */
export const eraserTool: CanvasTool = {
  id: 'eraser',
  cursor: 'crosshair',
  onPointerDown(ctx) {
    useToolStore.getState().setInteraction({ mode: 'ERASING' });
    erase(ctx);
  },
  onPointerMove(ctx) {
    if (useToolStore.getState().interaction.mode === 'ERASING') erase(ctx);
  },
  onPointerUp() {
    const { interaction, setInteraction } = useToolStore.getState();
    if (interaction.mode === 'ERASING') setInteraction(IDLE);
  },
};
