import { idsInRect, rectFromPoints } from '@board/canvas-engine';

import { hitTargets } from '../model/editor-commands';
import { isWithinSelection, outermostGroup, selectionRoots } from '../model/hierarchy';
import { IDLE, useCanvasStore, useSelectionStore, useToolStore, useViewportStore } from '../stores';
import type { CanvasTool } from './types';

/** Marquee drags shorter than this (screen px) count as a click on empty canvas. */
const CLICK_TOLERANCE = 3;

/**
 * Click selects (Shift toggles), dragging empty canvas draws a selection rectangle. Dragging elements is
 * handled by Konva's drag on the element node (see `element-drag`). A click on a group member selects the whole
 * group; double-clicking selects inside the group.
 */
export const selectTool: CanvasTool = {
  id: 'select',
  cursor: 'default',
  onPointerDown(ctx) {
    const selection = useSelectionStore.getState();
    if (ctx.targetId) {
      const { elements } = useCanvasStore.getState();
      if (ctx.shiftKey) {
        selection.toggle(outermostGroup(elements, ctx.targetId));
        return;
      }
      // Pressing on a selected item (or inside a selected group) keeps the selection, so it can be dragged.
      if (!isWithinSelection(elements, ctx.targetId, selection.selectedIds)) {
        selection.select([outermostGroup(elements, ctx.targetId)]);
      }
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
    const { elements } = useCanvasStore.getState();
    // Frames are selected only when fully inside the rectangle; group members select their whole group.
    const targets = hitTargets();
    const frames = new Set(
      idsInRect(
        rect,
        targets.filter((t) => elements[t.id]?.type === 'FRAME'),
        'contain',
      ),
    );
    const hits = idsInRect(
      rect,
      targets.filter((t) => elements[t.id]?.type !== 'FRAME'),
    ).map((id) => outermostGroup(elements, id));
    const picked = [...frames, ...hits];
    useSelectionStore
      .getState()
      .select(
        selectionRoots(
          elements,
          interaction.additive ? [...interaction.initial, ...picked] : picked,
        ),
      );
  },
};
