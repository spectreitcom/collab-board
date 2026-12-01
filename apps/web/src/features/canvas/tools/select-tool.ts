import { idsInRect, rectFromPoints } from '@board/canvas-engine';

import { hitTargets } from '../model/editor-commands';
import { IDLE, useSelectionStore, useToolStore, useViewportStore } from '../stores';
import type { CanvasTool } from './types';

/** Marquee drags shorter than this (screen px) count as a click on empty canvas. */
const CLICK_TOLERANCE = 3;

/**
 * Click selects (Shift toggles), dragging empty canvas draws a selection rectangle. Dragging elements is
 * handled by Konva's drag on the element node (see `useElementDrag`).
 */
export const selectTool: CanvasTool = {
  id: 'select',
  cursor: 'default',
  onPointerDown(ctx) {
    const selection = useSelectionStore.getState();
    if (ctx.targetId) {
      if (ctx.shiftKey) selection.toggle(ctx.targetId);
      else if (!selection.selectedIds.includes(ctx.targetId)) selection.select([ctx.targetId]);
      return;
    }
    if (!ctx.shiftKey) selection.clear();
    useToolStore.getState().setInteraction({
      mode: 'SELECTING',
      origin: ctx.world,
      current: ctx.world,
      additive: ctx.shiftKey,
      initial: useSelectionStore.getState().selectedIds,
    });
  },
  onPointerMove(ctx) {
    const { interaction, setInteraction } = useToolStore.getState();
    if (interaction.mode !== 'SELECTING') return;
    setInteraction({ ...interaction, current: ctx.world });
  },
  onPointerUp(ctx) {
    const { interaction, setInteraction } = useToolStore.getState();
    if (interaction.mode !== 'SELECTING') return;
    setInteraction(IDLE);
    const rect = rectFromPoints(interaction.origin, ctx.world);
    const zoom = useViewportStore.getState().viewport.zoom;
    if (Math.max(rect.width, rect.height) * zoom < CLICK_TOLERANCE) return;
    const hits = idsInRect(rect, hitTargets());
    useSelectionStore
      .getState()
      .select(interaction.additive ? [...interaction.initial, ...hits] : hits);
  },
};
