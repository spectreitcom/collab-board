import type { Point } from '@board/canvas-engine';
import type { KonvaEventObject } from 'konva/lib/Node';

import { updateElements } from '../model/editor-commands';
import {
  type ElementPatch,
  IDLE,
  useCanvasStore,
  useSelectionStore,
  useToolStore,
} from '../stores';

/*
 * Multi-element drag. Konva drags the grabbed node natively; the other selected nodes are moved imperatively by
 * the same delta, and the store is updated once on drag end — no React re-render per pointer move.
 */

let origins: Map<string, Point> | null = null;

export function onElementDragStart(event: KonvaEventObject<DragEvent>, id: string): void {
  if (event.target !== event.currentTarget) return;
  const selection = useSelectionStore.getState();
  if (!selection.selectedIds.includes(id)) {
    if (event.evt.shiftKey) selection.add([id]);
    else selection.select([id]);
  }
  const { elements } = useCanvasStore.getState();
  origins = new Map();
  for (const selectedId of useSelectionStore.getState().selectedIds) {
    const element = elements[selectedId];
    if (element && !element.locked) origins.set(selectedId, { x: element.x, y: element.y });
  }
  useToolStore.getState().setInteraction({ mode: 'DRAGGING' });
}

export function onElementDragMove(event: KonvaEventObject<DragEvent>, id: string): void {
  const start = origins?.get(id);
  const stage = event.target.getStage();
  if (!origins || !start || !stage || event.target !== event.currentTarget) return;
  const dx = event.target.x() - start.x;
  const dy = event.target.y() - start.y;
  for (const [otherId, origin] of origins) {
    if (otherId === id) continue;
    stage.findOne(`#${otherId}`)?.position({ x: origin.x + dx, y: origin.y + dy });
  }
}

export function onElementDragEnd(event: KonvaEventObject<DragEvent>): void {
  const stage = event.target.getStage();
  if (!origins || !stage || event.target !== event.currentTarget) return;
  const patches: Record<string, ElementPatch> = {};
  for (const id of origins.keys()) {
    const node = stage.findOne(`#${id}`);
    if (node) patches[id] = { x: node.x(), y: node.y() };
  }
  origins = null;
  updateElements(patches);
  useToolStore.getState().setInteraction(IDLE);
}
