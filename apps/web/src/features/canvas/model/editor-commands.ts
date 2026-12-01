import type { CanvasElement, EditableElementType } from '@board/contracts';
import {
  boundingRect,
  type HitTarget,
  keyAbove,
  keysAbove,
  type Rect,
  reorder,
  type ReorderAction,
  unionRects,
} from '@board/canvas-engine';

import {
  type ElementPatch,
  IDLE,
  type ToolId,
  useCanvasStore,
  useSelectionStore,
  useToolStore,
  useViewportStore,
} from '../stores';
import { createElement, hitShapeOf, toBox } from './element-model';

/*
 * Editor commands: the only place that changes the canvas model in response to user intent. Shortcuts, the
 * properties panel and tools call these, so read-only and lock rules live in one place.
 */

const DUPLICATE_OFFSET = 24;

const canvas = () => useCanvasStore.getState();
const selection = () => useSelectionStore.getState();

export function canEdit(): boolean {
  return canvas().session?.canEdit ?? false;
}

/** Elements in render order (bottom to top). */
export function orderedElements(): CanvasElement[] {
  const { elements, order } = canvas();
  return order.map((id) => elements[id]!);
}

export function selectedElements(): CanvasElement[] {
  const { elements } = canvas();
  return selection()
    .selectedIds.map((id) => elements[id])
    .filter((e): e is CanvasElement => e !== undefined);
}

/** Selected elements that normal editing may change (locked ones are skipped — spec 10.13). */
function editableSelection(): CanvasElement[] {
  return canEdit() ? selectedElements().filter((e) => !e.locked) : [];
}

export function hitTargets(): HitTarget[] {
  return orderedElements()
    .filter((e) => e.visible)
    .map((e) => ({ id: e.id, box: toBox(e), shape: hitShapeOf(e.type) }));
}

export function addElement(type: EditableElementType, rect: Rect): CanvasElement | null {
  const session = canvas().session;
  if (!session?.canEdit) return null;
  const element = createElement(type, rect, {
    boardId: session.boardId,
    userId: session.userId,
    orderKey: keyAbove(orderedElements()),
    now: new Date(),
  });
  canvas().add([element]);
  selection().select([element.id]);
  return element;
}

export function updateElements(patches: Record<string, ElementPatch>): void {
  if (!canEdit()) return;
  const { elements } = canvas();
  const allowed: Record<string, ElementPatch> = {};
  for (const [id, patch] of Object.entries(patches)) {
    const element = elements[id];
    if (!element) continue;
    // Locked elements only accept the unlock itself.
    if (element.locked && !(Object.keys(patch).length === 1 && patch.locked === false)) continue;
    allowed[id] = patch;
  }
  if (Object.keys(allowed).length > 0) canvas().update(allowed);
}

export function updateSelection(patch: ElementPatch | ((e: CanvasElement) => ElementPatch)): void {
  const patches: Record<string, ElementPatch> = {};
  for (const element of editableSelection()) {
    patches[element.id] = typeof patch === 'function' ? patch(element) : patch;
  }
  updateElements(patches);
}

export function setSelectionLocked(locked: boolean): void {
  if (!canEdit()) return;
  const patches: Record<string, ElementPatch> = {};
  for (const element of selectedElements()) patches[element.id] = { locked };
  canvas().update(patches);
}

export function deleteSelection(): void {
  const ids = editableSelection().map((e) => e.id);
  if (ids.length === 0) return;
  canvas().remove(ids);
  selection().retain(new Set(canvas().order));
}

export function deleteElement(id: string): void {
  if (!canEdit()) return;
  canvas().remove([id]);
  selection().retain(new Set(canvas().order));
}

export function duplicateSelection(): void {
  const source = canEdit() ? selectedElements() : [];
  if (source.length === 0) return;
  const session = canvas().session!;
  const ordered = orderedElements().filter((e) => source.includes(e));
  const keys = keysAbove(orderedElements(), ordered.length);
  const now = new Date().toISOString();
  const copies: CanvasElement[] = ordered.map((element, index) => ({
    ...structuredClone(element),
    id: crypto.randomUUID(),
    x: element.x + DUPLICATE_OFFSET,
    y: element.y + DUPLICATE_OFFSET,
    orderKey: keys[index]!,
    locked: false,
    version: 1,
    createdBy: session.userId,
    updatedBy: session.userId,
    createdAt: now,
    updatedAt: now,
  }));
  canvas().add(copies);
  selection().select(copies.map((c) => c.id));
}

export function nudgeSelection(dx: number, dy: number): void {
  updateSelection((e) => ({ x: e.x + dx, y: e.y + dy }));
}

export function reorderSelection(action: ReorderAction): void {
  const ids = editableSelection().map((e) => e.id);
  if (ids.length === 0) return;
  const changes = reorder(orderedElements(), ids, action);
  if (changes.size > 0) canvas().setOrderKeys(changes);
}

export function selectAll(): void {
  selection().select(
    orderedElements()
      .filter((e) => e.visible)
      .map((e) => e.id),
  );
}

export function setTool(tool: ToolId): void {
  if (!canEdit() && tool !== 'select' && tool !== 'hand') return;
  useToolStore.getState().setTool(tool);
}

/** Escape: leave the current gesture, then the selection, then the active tool. */
export function cancel(): void {
  const tools = useToolStore.getState();
  if (tools.interaction.mode !== 'IDLE') {
    tools.setInteraction(IDLE);
    return;
  }
  if (selection().selectedIds.length > 0) {
    selection().clear();
    return;
  }
  tools.setTool('select');
}

export function contentBounds(): Rect | null {
  return unionRects(orderedElements().map((e) => boundingRect(toBox(e))));
}

export function zoomToContent(): void {
  useViewportStore.getState().fit(contentBounds());
}

/**
 * Ends text editing: empty text elements are removed, everything else keeps the new text. Text elements also take
 * `contentHeight` (their measured content height), so wrapped lines are never clipped.
 */
export function commitText(id: string, text: string, contentHeight?: number): void {
  const element = canvas().elements[id];
  const tools = useToolStore.getState();
  if (tools.interaction.mode === 'EDITING_TEXT' && tools.interaction.elementId === id) {
    tools.setInteraction(IDLE);
  }
  if (!element || !canEdit()) return;
  if (element.type === 'TEXT' && text.trim() === '') {
    deleteElement(id);
    return;
  }
  const patch: ElementPatch = {};
  if (text !== element.properties.text) patch.properties = { text };
  if (
    element.type === 'TEXT' &&
    contentHeight !== undefined &&
    Math.abs(contentHeight - element.height) > 0.5
  ) {
    patch.height = contentHeight;
  }
  if (Object.keys(patch).length > 0) updateElements({ [id]: patch });
}

/** Double click: edit the element's text unless it is locked or the board is read-only. */
export function startTextEditing(id: string): void {
  const element = canvas().elements[id];
  if (!element || element.locked || !canEdit()) return;
  selection().select([id]);
  useToolStore.getState().setInteraction({ mode: 'EDITING_TEXT', elementId: id });
}
