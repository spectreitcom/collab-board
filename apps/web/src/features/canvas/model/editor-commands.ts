import type { CanvasElement, ConnectorEndpoint, FreehandTool, LinkPreview } from '@board/contracts';
import {
  boundingRect,
  distanceToPolyline,
  hitTestBox,
  type HitTarget,
  keyAbove,
  keysAbove,
  type Point,
  type Rect,
  reorder,
  type ReorderAction,
  toLocal,
  unionRects,
} from '@board/canvas-engine';

import {
  type ElementPatch,
  IDLE,
  type ToolId,
  useCanvasStore,
  useMediaStore,
  useSelectionStore,
  useToolStore,
  useViewportStore,
} from '../stores';
import { canAttach } from './connectors';
import {
  type BoxElementType,
  createConnectorElement,
  createElement,
  createFreehandElement,
  createImageElement,
  createLinkElement,
  type ElementContext,
  hitShapeOf,
  isTextElementType,
  linkCardHeight,
  PEN_STYLE,
  textOf,
  toBox,
} from './element-model';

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

/** Context for a new element on top of the board, or null on read-only boards. */
function newElementContext(): ElementContext | null {
  const session = canvas().session;
  if (!session?.canEdit) return null;
  return {
    boardId: session.boardId,
    userId: session.userId,
    orderKey: keyAbove(orderedElements()),
    now: new Date(),
  };
}

function insert(element: CanvasElement, select = true): CanvasElement {
  canvas().add([element]);
  if (select) selection().select([element.id]);
  return element;
}

export function addElement(type: BoxElementType, rect: Rect): CanvasElement | null {
  const context = newElementContext();
  return context ? insert(createElement(type, rect, context)) : null;
}

export function addImage(
  centre: Point,
  image: { assetId: string; width: number; height: number; alt: string },
): CanvasElement | null {
  const context = newElementContext();
  return context ? insert(createImageElement(centre, image, context)) : null;
}

export function addLink(centre: Point, preview: LinkPreview): CanvasElement | null {
  const context = newElementContext();
  return context ? insert(createLinkElement(centre, preview, context)) : null;
}

/** Applies a fetched preview to a link card; the card grows when a picture or video appears. */
export function applyLinkPreview(id: string, preview: LinkPreview): void {
  const element = canvas().elements[id];
  if (element?.type !== 'LINK') return;
  const height = linkCardHeight(preview);
  updateElements({
    [id]: {
      y: element.y - (height - element.height) / 2,
      height,
      properties: {
        url: preview.url,
        title: preview.title.slice(0, 300),
        description: preview.description.slice(0, 1_000),
        siteName: preview.siteName.slice(0, 120),
        imageAssetId: preview.imageAssetId,
        embed: preview.embed,
      },
    },
  });
}

/** Pen and highlighter strokes are not selected after drawing, so drawing can continue. */
export function addFreehand(points: readonly Point[], tool: FreehandTool): CanvasElement | null {
  const context = newElementContext();
  if (!context || points.length === 0) return null;
  return insert(createFreehandElement(points, tool, PEN_STYLE[tool], context), false);
}

/** Top-most element a connector end may attach to at `point` (never a connector). */
export function attachableElementAt(point: Point, excludeId?: string | null): string | null {
  const targets = hitTargets().filter((t) => {
    const element = canvas().elements[t.id];
    return t.id !== excludeId && canAttach(element);
  });
  for (let i = targets.length - 1; i >= 0; i--) {
    const target = targets[i]!;
    if (hitTestBox(point, target.box, target.shape, 2)) return target.id;
  }
  return null;
}

export function addConnector(
  source: ConnectorEndpoint,
  target: ConnectorEndpoint,
): CanvasElement | null {
  const context = newElementContext();
  if (!context) return null;
  if (source.elementId !== null && source.elementId === target.elementId) return null;
  return insert(createConnectorElement(source, target, context));
}

/** Moves one end of a connector: attaches it to the element under `point`, or leaves it free there. */
export function moveConnectorEnd(id: string, end: 'source' | 'target', point: Point): void {
  const connector = canvas().elements[id];
  if (connector?.type !== 'CONNECTOR') return;
  const other = end === 'source' ? connector.properties.target : connector.properties.source;
  const elementId = attachableElementAt(point, other.elementId);
  const endpoint: ConnectorEndpoint = { elementId, anchor: 'auto', x: point.x, y: point.y };
  updateElements({ [id]: { properties: { [end]: endpoint } } });
}

/** Deletes pen and highlighter strokes within `radius` of `point` (world units). */
export function eraseStrokesAt(point: Point, radius: number): void {
  if (!canEdit()) return;
  const hits = orderedElements().filter((element) => {
    if (element.type !== 'FREEHAND' || element.locked || !element.visible) return false;
    const reach = element.properties.strokeWidth / 2 + radius;
    if (!hitTestBox(point, toBox(element), 'rect', reach)) return false;
    return distanceToPolyline(toLocal(point, toBox(element)), element.properties.points) <= reach;
  });
  if (hits.length === 0) return;
  canvas().remove(hits.map((e) => e.id));
  selection().retain(new Set(canvas().order));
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
  const newIds = new Map(ordered.map((element) => [element.id, crypto.randomUUID()]));
  const copies: CanvasElement[] = ordered.map((element, index) => {
    const copy: CanvasElement = {
      ...structuredClone(element),
      id: newIds.get(element.id)!,
      x: element.x + DUPLICATE_OFFSET,
      y: element.y + DUPLICATE_OFFSET,
      orderKey: keys[index]!,
      locked: false,
      version: 1,
      createdBy: session.userId,
      updatedBy: session.userId,
      createdAt: now,
      updatedAt: now,
    };
    if (copy.type === 'CONNECTOR') {
      // Ends attached to duplicated elements follow the copies; other ends stay where they were attached.
      for (const end of [copy.properties.source, copy.properties.target]) {
        if (end.elementId && newIds.has(end.elementId)) end.elementId = newIds.get(end.elementId)!;
        end.x += DUPLICATE_OFFSET;
        end.y += DUPLICATE_OFFSET;
      }
    }
    return copy;
  });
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

/** Escape: stop a playing video, leave the current gesture, then the selection, then the active tool. */
export function cancel(): void {
  const media = useMediaStore.getState();
  if (media.playingId) {
    media.stop();
    return;
  }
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
  const current = textOf(element);
  if (current === null) return;
  if (element.type === 'TEXT' && text.trim() === '') {
    deleteElement(id);
    return;
  }
  const patch: ElementPatch = {};
  if (text !== current) patch.properties = { text };
  if (
    element.type === 'TEXT' &&
    contentHeight !== undefined &&
    Math.abs(contentHeight - element.height) > 0.5
  ) {
    patch.height = contentHeight;
  }
  if (Object.keys(patch).length > 0) updateElements({ [id]: patch });
}

/** Double click: edit the element's text unless it is locked, has no text, or the board is read-only. */
export function startTextEditing(id: string): void {
  const element = canvas().elements[id];
  if (!element || element.locked || !canEdit() || !isTextElementType(element.type)) return;
  selection().select([id]);
  useToolStore.getState().setInteraction({ mode: 'EDITING_TEXT', elementId: id });
}

/** Double click: edits text, plays a video card in place, or opens a link card in a new tab. */
export function activateElement(id: string): void {
  const element = canvas().elements[id];
  if (!element) return;
  if (element.type === 'LINK') {
    if (element.properties.embed) useMediaStore.getState().play(id);
    else window.open(element.properties.url, '_blank', 'noopener,noreferrer');
    return;
  }
  startTextEditing(id);
}
