import {
  expandRect,
  type Point,
  type Rect,
  rectFromPoints,
  rectsIntersect,
  screenToWorld,
} from '@board/canvas-engine';
import type Konva from 'konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import { type RefObject, useEffect, useRef, useState } from 'react';

import { pointsBounds } from '../model/branch-line';
import {
  DETACH_DISTANCE,
  type DropTarget,
  findDropTarget,
  findFreeDrop,
  type FreeDrop,
} from '../model/drop-target';
import { canEditMap, moveTopicTo, startEditingTopic } from '../model/mindmap-commands';
import {
  controlsWithHandle,
  defaultControls,
  type HandleIndex,
} from '../model/relationship-controls';
import {
  addFloatingTopic,
  addRelationshipTo,
  cancelRelationship,
  detachTopic,
  moveFloatingTopic,
  setRelationshipControls,
  startEditingStructure,
} from '../model/structure-commands';
import type { MapLayout } from '../model/use-layout';
import { useMapViewportStore } from '../stores/map-viewport-store';
import { type StructureSelection, useMindMapStore } from '../stores/mindmap-store';
import { useStructureToolStore } from '../stores/structure-tool-store';

/** Movement (screen px) before a press on a topic becomes a drag, or a press on empty space a pan. */
const DRAG_THRESHOLD = 4;
/** Farther than this (screen px) from every topic, a drop snaps back. */
const DROP_DISTANCE = 60;

export interface TopicDrag {
  id: string;
  /** Top-left corner of the dragged box (world), following the pointer. */
  origin: Point;
  drop: DropTarget | null;
  /** No target, far from every box: the topic detaches (or, when floating, moves) here. */
  free: FreeDrop | null;
}

/** A relationship control handle being dragged to `point` (world). */
export interface HandleDrag {
  id: string;
  index: HandleIndex;
  point: Point;
}

export interface MapGesture {
  drag: TopicDrag | null;
  handle: HandleDrag | null;
  /** Shift + drag on empty space: the selection rectangle (world). */
  selectionBox: Rect | null;
  panning: boolean;
}

/** One press on the map: on empty canvas (the stage itself, left button, no tool), and whether it moved. */
interface Press {
  empty: boolean;
  moved: boolean;
}

/** Distance (screen px) around a summary bracket that still counts as the bracket for a double click. */
const BRACKET_SLACK = 6;

const IDLE: MapGesture = { drag: null, handle: null, selectionBox: null, panning: false };

function topicIdOf(target: Konva.Node): string | null {
  return target.findAncestor('.topic', true)?.id() ?? null;
}

/** The relationship or boundary under the pointer (their layers name their groups). */
function structureOf(target: Konva.Node): StructureSelection | null {
  const relationship = target.findAncestor('.relationship', true);
  if (relationship) return { kind: 'relationships', id: relationship.id() };
  const boundary = target.findAncestor('.boundary', true);
  return boundary ? { kind: 'boundaries', id: boundary.id() } : null;
}

/** The relationship control handle under the pointer (`RelationshipHandles` names them). */
function handleOf(target: Konva.Node): { id: string; index: HandleIndex } | null {
  if (!target.hasName('relationship-handle')) return null;
  const index = target.getAttr('handleIndex') as unknown;
  const id = target.getAttr('relationshipId') as unknown;
  return typeof id === 'string' && (index === 0 || index === 1) ? { id, index } : null;
}

/**
 * Pointer gestures on the map (spec "Mouse"): click selects, Shift + click toggles, a drag on a topic moves it (drop
 * indicator, invalid drops snap back; far from every topic it detaches into a floating topic, or a floating topic
 * moves), a drag on empty space pans, with Shift it draws a selection rectangle that extends the selection; a press on
 * a relationship or a boundary selects it (also on read-only maps) and a drag from there pans; the control handles of
 * the selected relationship reshape it; with the relationship tool on, a click on a topic connects it; a right click
 * selects the topic for the context menu; a double click edits a topic, a relationship label or a boundary title, and
 * on empty space adds a floating topic. Moves and releases are tracked on the window so gestures survive leaving the
 * map.
 */
export function useMapPointer(
  stageRef: RefObject<Konva.Stage | null>,
  mapRef: RefObject<MapLayout | null>,
  focusMap: () => void,
) {
  const [gesture, setGesture] = useState<MapGesture>(IDLE);

  const screenPoint = (event: MouseEvent): Point | null => {
    const container = stageRef.current?.container();
    if (!container) return null;
    const bounds = container.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  };
  const worldPoint = (screen: Point) =>
    screenToWorld(screen, useMapViewportStore.getState().viewport);

  // The window listeners of the gesture in progress, removed on release or when the map unmounts.
  const stopTracking = useRef<(() => void) | null>(null);
  // Leaving the map (the outline opens, the editor closes) ends the gesture and the relationship tool.
  useEffect(
    () => () => {
      stopTracking.current?.();
      cancelRelationship();
    },
    [],
  );

  // The last two presses: a double click adds a floating topic only after two clicks on empty canvas, never after
  // pans, box selections or presses on a handle (Konva reports `dblclick` for any two quick releases).
  const presses = useRef<Press[]>([]);

  /**
   * Follows a gesture on the window until release. With `onCancel`, `pointercancel` and Escape abort it instead
   * (nothing is saved); otherwise `pointercancel` counts as the release.
   */
  const track = (
    onMove: (event: PointerEvent) => void,
    onUp: (event: PointerEvent) => void,
    onCancel?: () => void,
  ) => {
    stopTracking.current?.();
    const stop = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', escape, true);
      if (stopTracking.current === stop) stopTracking.current = null;
    };
    const up = (event: PointerEvent) => {
      stop();
      onUp(event);
    };
    const cancel = (event: PointerEvent) => {
      if (!onCancel) return up(event);
      stop();
      onCancel();
    };
    const escape = (event: KeyboardEvent) => {
      if (!onCancel || event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      stop();
      onCancel();
    };
    stopTracking.current = stop;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    if (onCancel) window.addEventListener('keydown', escape, true);
  };

  const onPointerDown = (event: KonvaEventObject<PointerEvent>) => {
    const evt = event.evt;
    const store = useMindMapStore.getState();
    const topicId = topicIdOf(event.target);
    if (evt.button === 2) {
      // The context menu opens next and acts on the clicked topic (or relationship, boundary).
      const picked = topicId ? null : structureOf(event.target);
      if (picked) store.selectStructure(picked);
      else if (topicId && !store.selection.includes(topicId)) store.select([topicId], topicId);
      return;
    }
    // Pressing the map ends title editing (the textarea commits on blur) and takes the keyboard focus.
    focusMap();
    const start = screenPoint(evt);
    if (!start) return;
    const relationshipFrom = useStructureToolStore.getState().relationshipFrom;
    const press: Press = {
      empty:
        event.target === event.target.getStage() && evt.button === 0 && relationshipFrom === null,
      moved: false,
    };
    presses.current = [...presses.current.slice(-1), press];
    const moved = (event: PointerEvent) => {
      const point = screenPoint(event);
      const far =
        point !== null && Math.hypot(point.x - start.x, point.y - start.y) >= DRAG_THRESHOLD;
      if (far) press.moved = true;
      return far;
    };

    // The relationship tool: a click on a topic connects it, anywhere else only ends the tool.
    if (relationshipFrom !== null && evt.button === 0) {
      const boxes = mapRef.current?.layout.boxes;
      const from = boxes?.get(relationshipFrom);
      const to = topicId ? boxes?.get(topicId) : undefined;
      if (topicId && from && to) {
        addRelationshipTo(topicId, defaultControls(from, to));
        return;
      }
      cancelRelationship();
      return;
    }

    const handle = evt.button === 0 && canEditMap() ? handleOf(event.target) : null;
    if (handle) {
      track(
        (move) => {
          const point = screenPoint(move);
          if (point) setGesture({ ...IDLE, handle: { ...handle, point: worldPoint(point) } });
        },
        (up) => {
          setGesture(IDLE);
          const point = screenPoint(up);
          const curve = mapRef.current?.layout.relationships.find((r) => r.id === handle.id);
          const relationship = useMindMapStore.getState().relationships[handle.id];
          if (!point || !curve || !relationship || !moved(up)) return;
          setRelationshipControls(
            handle.id,
            controlsWithHandle(
              curve.points,
              relationship.controls,
              handle.index,
              worldPoint(point),
            ),
          );
        },
        () => setGesture(IDLE),
      );
      return;
    }

    if (topicId && evt.button === 0) {
      if (evt.shiftKey) {
        const selection = store.selection.includes(topicId)
          ? store.selection.filter((id) => id !== topicId)
          : [...store.selection, topicId];
        store.select(selection, topicId);
        return;
      }
      if (!store.selection.includes(topicId)) store.select([topicId], topicId);
      const map = mapRef.current;
      const box = map?.layout.boxes.get(topicId);
      const draggable =
        // Not the root, nor the focus topic (the root on screen while focused).
        canEditMap() && map !== null && box !== undefined && topicId !== map.visible.rootId;
      const grab = worldPoint(start);
      let dragging = false;
      let drop: DropTarget | null = null;
      let free: FreeDrop | null = null;
      track(
        (move) => {
          if (!draggable || (!dragging && !moved(move))) return;
          dragging = true;
          const point = screenPoint(move);
          const latest = mapRef.current;
          if (!point || !latest) return;
          const world = worldPoint(point);
          const zoom = useMapViewportStore.getState().viewport.zoom;
          // Within the focus: the focus topic only takes children, as the root does.
          drop = findDropTarget({
            tree: latest.scope,
            layout: latest.layout,
            kind: latest.kind,
            dragged: topicId,
            point: world,
            maxDistance: DROP_DISTANCE / zoom,
          });
          const origin = { x: box.x + world.x - grab.x, y: box.y + world.y - grab.y };
          free = drop
            ? null
            : findFreeDrop({
                tree: latest.tree,
                layout: latest.layout,
                dragged: topicId,
                point: world,
                centre: { x: origin.x + box.width / 2, y: origin.y + box.height / 2 },
                minDistance: DETACH_DISTANCE / zoom,
              });
          setGesture({ ...IDLE, drag: { id: topicId, origin, drop, free } });
        },
        () => {
          setGesture(IDLE);
          // An invalid drop (no target, or one moveTo refuses) leaves the topic where it was.
          if (dragging && drop) moveTopicTo(topicId, drop.target);
          else if (dragging && free?.kind === 'detach') detachTopic(topicId, free.position);
          else if (dragging && free?.kind === 'move') moveFloatingTopic(topicId, free.position);
          // A plain click on one topic of a multi-selection selects just that topic.
          if (!dragging) useMindMapStore.getState().select([topicId], topicId);
        },
      );
      return;
    }

    // A press on a relationship or a boundary selects it; dragging from there pans like empty space.
    const picked = topicId ? null : structureOf(event.target);
    if (picked && evt.button === 0 && !evt.shiftKey) store.selectStructure(picked);

    if (!topicId && evt.button === 0 && evt.shiftKey) {
      const from = worldPoint(start);
      const before = store.selection;
      let boxing = false;
      track(
        (move) => {
          if (!boxing && !moved(move)) return;
          boxing = true;
          const point = screenPoint(move);
          if (point) setGesture({ ...IDLE, selectionBox: rectFromPoints(from, worldPoint(point)) });
        },
        (up) => {
          setGesture(IDLE);
          // A Shift + click on empty space keeps the selection.
          if (!boxing) return;
          const point = screenPoint(up);
          const map = mapRef.current;
          if (!point || !map) return;
          const rect = rectFromPoints(from, worldPoint(point));
          const hits = [...map.layout.boxes]
            .filter(([, b]) => rectsIntersect(rect, b))
            .map(([id]) => id);
          if (hits.length > 0)
            useMindMapStore.getState().select([...before, ...hits], hits.at(-1)!);
        },
      );
      return;
    }

    if (evt.button !== 0 && evt.button !== 1) return;
    // Empty space (or the middle button anywhere): pan; a click without movement clears the selection.
    let last = start;
    let panned = false;
    track(
      (move) => {
        const point = screenPoint(move);
        if (!point || (!panned && !moved(move))) return;
        if (!panned) setGesture({ ...IDLE, panning: true });
        panned = true;
        useMapViewportStore.getState().pan({ x: point.x - last.x, y: point.y - last.y });
        last = point;
      },
      () => {
        setGesture(IDLE);
        if (!panned && !topicId && !picked && evt.button === 0)
          useMindMapStore.getState().select([], null);
      },
    );
  };

  const onDblClick = (event: KonvaEventObject<MouseEvent>) => {
    const topicId = topicIdOf(event.target);
    if (topicId) {
      startEditingTopic(topicId);
      return;
    }
    // A control handle edits its relationship's label: on a short curve the handles cover its middle, where the label
    // (or, while empty, nothing at all) is drawn.
    const handle = handleOf(event.target);
    const picked = handle
      ? { kind: 'relationships' as const, id: handle.id }
      : structureOf(event.target);
    if (picked) {
      startEditingStructure(picked);
      return;
    }
    // Empty space: a floating topic centred at the pointer (relative to the root's centre), after two clean clicks.
    const clicks = presses.current;
    if (clicks.length < 2 || clicks.some((press) => !press.empty || press.moved)) return;
    const screen = screenPoint(event.evt);
    const map = mapRef.current;
    const root = map?.layout.boxes.get(map.tree.rootId);
    if (!screen || !map || !root || !canEditMap()) return;
    const world = worldPoint(screen);
    // Summary brackets are drawn on a non-listening layer: a double click on one is not empty canvas.
    const slack = BRACKET_SLACK / useMapViewportStore.getState().viewport.zoom;
    const onBracket = map.layout.summaries.some(({ bracket }) =>
      rectsIntersect(expandRect(pointsBounds(bracket), slack), {
        x: world.x,
        y: world.y,
        width: 0,
        height: 0,
      }),
    );
    if (onBracket) return;
    addFloatingTopic({
      x: world.x - (root.x + root.width / 2),
      y: world.y - (root.y + root.height / 2),
    });
  };

  return { gesture, onPointerDown, onDblClick };
}
