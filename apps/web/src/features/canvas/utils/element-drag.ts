import type { CanvasElement } from '@board/contracts';
import {
  boundingRect,
  expandRect,
  type Point,
  type Rect,
  rectsIntersect,
  snapRectToGrid,
  snapToElements,
  unionRects,
  visibleWorldRect,
} from '@board/canvas-engine';
import type { KonvaEventObject } from 'konva/lib/Node';

import { connectorGeometry, isAttachedTo } from '../model/connectors';
import { translateElements } from '../model/editor-commands';
import { toBox } from '../model/element-model';
import {
  isEffectivelyLocked,
  isWithinSelection,
  outermostGroup,
  selectionRoots,
  withDescendants,
} from '../model/hierarchy';
import {
  GRID_SIZE,
  IDLE,
  useCanvasStore,
  useSelectionStore,
  useSnapStore,
  useToolStore,
  useViewportStore,
} from '../stores';

/*
 * Multi-element drag. Konva drags the grabbed node natively; the other moving nodes (the selection with the members
 * of selected groups and frames) are moved imperatively by the same delta, and the store is updated once on drag end
 * — no React re-render per pointer move. The movement snaps to nearby elements (with alignment guides) or to the grid
 * (spec 23); holding Alt moves freely.
 */

/** Snap distance in screen pixels. */
const SNAP_THRESHOLD_PX = 6;
/** Elements farther than this from the view are not snap candidates. */
const SNAP_MARGIN_PX = 200;

interface DragState {
  roots: string[];
  origins: Map<string, Point>;
  /** Bounds of everything that moves, at the start. */
  bounds: Rect | null;
  /** Bounds of other visible elements (snap candidates). */
  others: Rect[];
  /** Connectors attached to a moving element: re-routed on every move, so collected once at the start. */
  connectors: string[];
}

let drag: DragState | null = null;

export function onElementDragStart(event: KonvaEventObject<DragEvent>, id: string): void {
  if (event.target !== event.currentTarget) return;
  const selection = useSelectionStore.getState();
  const { elements } = useCanvasStore.getState();
  if (!isWithinSelection(elements, id, selection.selectedIds)) {
    if (event.evt.shiftKey) selection.add([outermostGroup(elements, id)]);
    else selection.select([outermostGroup(elements, id)]);
  }
  const selected = useSelectionStore.getState().selectedIds;
  // The grabbed member of a selected group moves with the group.
  const grabbed = selected.includes(id)
    ? id
    : (selected.find((s) => withDescendants(elements, [s]).has(id)) ?? id);
  const roots = selectionRoots(elements, selected.includes(grabbed) ? selected : [grabbed]);
  const moving = withDescendants(elements, roots);
  const origins = new Map<string, Point>();
  const rects: Rect[] = [];
  for (const movingId of moving) {
    const element = elements[movingId]!;
    if (element.type === 'CONNECTOR' || isEffectivelyLocked(elements, movingId)) continue;
    origins.set(movingId, { x: element.x, y: element.y });
    if (element.type !== 'GROUP') rects.push(boundingRect(toBox(element)));
  }
  // Konva moves the grabbed node itself; it must be part of the movement.
  if (!origins.has(id)) {
    const element = elements[id]!;
    origins.set(id, { x: element.x, y: element.y });
  }
  drag = {
    roots,
    origins,
    bounds: unionRects(rects),
    others: snapCandidates(elements, moving),
    connectors: attachedConnectors(elements, new Set(origins.keys())),
  };
  useToolStore.getState().setInteraction({ mode: 'DRAGGING' });
}

function attachedConnectors(
  elements: Readonly<Record<string, CanvasElement>>,
  moving: ReadonlySet<string>,
): string[] {
  const ids: string[] = [];
  for (const element of Object.values(elements)) {
    if (element.type === 'CONNECTOR' && isAttachedTo(element, moving)) {
      ids.push(element.id);
    }
  }
  return ids;
}

function snapCandidates(
  elements: Readonly<Record<string, CanvasElement>>,
  moving: ReadonlySet<string>,
): Rect[] {
  const { viewport, screen } = useViewportStore.getState();
  const region = expandRect(visibleWorldRect(viewport, screen), SNAP_MARGIN_PX / viewport.zoom);
  const rects: Rect[] = [];
  for (const element of Object.values(elements)) {
    if (moving.has(element.id) || !element.visible) continue;
    if (element.type === 'CONNECTOR' || element.type === 'GROUP') continue;
    const rect = boundingRect(toBox(element));
    if (rectsIntersect(rect, region)) rects.push(rect);
  }
  return rects;
}

function snapped(delta: Point, free: boolean): Point {
  const snap = useSnapStore.getState();
  if (!drag?.bounds || free) {
    snap.setGuides([]);
    return delta;
  }
  const moved = { ...drag.bounds, x: drag.bounds.x + delta.x, y: drag.bounds.y + delta.y };
  const zoom = useViewportStore.getState().viewport.zoom;
  const result = snap.snapToGrid
    ? snapRectToGrid(moved, GRID_SIZE)
    : snapToElements(moved, drag.others, SNAP_THRESHOLD_PX / zoom);
  snap.setGuides(result.guides);
  return { x: delta.x + result.dx, y: delta.y + result.dy };
}

export function onElementDragMove(event: KonvaEventObject<DragEvent>, id: string): void {
  const start = drag?.origins.get(id);
  const stage = event.target.getStage();
  if (!drag || !start || !stage || event.target !== event.currentTarget) return;
  const delta = snapped(
    { x: event.target.x() - start.x, y: event.target.y() - start.y },
    event.evt.altKey,
  );
  event.target.position({ x: start.x + delta.x, y: start.y + delta.y });
  const live = new Map<string, Point>();
  for (const [otherId, origin] of drag.origins) {
    const position = { x: origin.x + delta.x, y: origin.y + delta.y };
    live.set(otherId, position);
    if (otherId !== id) stage.findOne(`#${otherId}`)?.position(position);
    // Frame titles are separate nodes.
    stage.findOne(`#title-${otherId}`)?.position(position);
  }
  // Connectors follow the dragged elements immediately (spec 10.6); the store catches up on drag end.
  const { elements } = useCanvasStore.getState();
  for (const connectorId of drag.connectors) {
    const element = elements[connectorId];
    if (element?.type !== 'CONNECTOR') continue;
    const { route } = connectorGeometry(element, elements, live);
    stage.findOne(`#${connectorId}`)?.setAttrs({ points: route.points, bezier: route.bezier });
  }
}

export function onElementDragEnd(event: KonvaEventObject<DragEvent>, id: string): void {
  const start = drag?.origins.get(id);
  if (!drag || !start || event.target !== event.currentTarget) return;
  const dx = event.target.x() - start.x;
  const dy = event.target.y() - start.y;
  const { roots } = drag;
  drag = null;
  useSnapStore.getState().setGuides([]);
  // One change: positions of everything that moved, and frame membership at the drop position.
  translateElements(roots, dx, dy);
  useToolStore.getState().setInteraction(IDLE);
}
