import {
  type Point,
  type Rect,
  rectFromPoints,
  rectsIntersect,
  screenToWorld,
} from '@board/canvas-engine';
import type Konva from 'konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import { type RefObject, useEffect, useRef, useState } from 'react';

import { type DropTarget, findDropTarget } from '../model/drop-target';
import { canEditMap, moveTopicTo, startEditingTopic } from '../model/mindmap-commands';
import type { MapLayout } from '../model/use-layout';
import { useMapViewportStore } from '../stores/map-viewport-store';
import { type StructureSelection, useMindMapStore } from '../stores/mindmap-store';

/** Movement (screen px) before a press on a topic becomes a drag, or a press on empty space a pan. */
const DRAG_THRESHOLD = 4;
/** Farther than this (screen px) from every topic, a drop snaps back. */
const DROP_DISTANCE = 60;

export interface TopicDrag {
  id: string;
  /** Top-left corner of the dragged box (world), following the pointer. */
  origin: Point;
  drop: DropTarget | null;
}

export interface MapGesture {
  drag: TopicDrag | null;
  /** Shift + drag on empty space: the selection rectangle (world). */
  selectionBox: Rect | null;
  panning: boolean;
}

const IDLE: MapGesture = { drag: null, selectionBox: null, panning: false };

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

/**
 * Pointer gestures on the map (spec "Mouse"): click selects, Shift + click toggles, a drag on a topic moves it (drop
 * indicator, invalid drops snap back), a drag on empty space pans, with Shift it draws a selection rectangle that
 * extends the selection; a click on a relationship or a boundary selects it (also on read-only maps); a right click
 * selects the topic for the context menu; a double click edits. Moves and
 * releases are tracked on the window so gestures survive leaving the map.
 */
export function useMapPointer(
  stageRef: RefObject<Konva.Stage | null>,
  mapRef: RefObject<MapLayout | null>,
  focusMap: () => void,
) {
  const [gesture, setGesture] = useState<MapGesture>(IDLE);

  const screenPoint = (event: PointerEvent): Point | null => {
    const container = stageRef.current?.container();
    if (!container) return null;
    const bounds = container.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  };
  const worldPoint = (screen: Point) =>
    screenToWorld(screen, useMapViewportStore.getState().viewport);

  // The window listeners of the gesture in progress, removed on release or when the map unmounts.
  const stopTracking = useRef<(() => void) | null>(null);
  useEffect(() => () => stopTracking.current?.(), []);

  const track = (onMove: (event: PointerEvent) => void, onUp: (event: PointerEvent) => void) => {
    stopTracking.current?.();
    const stop = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (stopTracking.current === stop) stopTracking.current = null;
    };
    const up = (event: PointerEvent) => {
      stop();
      onUp(event);
    };
    stopTracking.current = stop;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const onPointerDown = (event: KonvaEventObject<PointerEvent>) => {
    const evt = event.evt;
    const store = useMindMapStore.getState();
    const topicId = topicIdOf(event.target);
    if (evt.button === 2) {
      // The context menu opens next and acts on the clicked topic.
      if (topicId && !store.selection.includes(topicId)) store.select([topicId], topicId);
      return;
    }
    // Pressing the map ends title editing (the textarea commits on blur) and takes the keyboard focus.
    focusMap();
    const start = screenPoint(evt);
    if (!start) return;
    const moved = (event: PointerEvent) => {
      const point = screenPoint(event);
      return point !== null && Math.hypot(point.x - start.x, point.y - start.y) >= DRAG_THRESHOLD;
    };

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
        canEditMap() && map !== null && box !== undefined && topicId !== map.tree.rootId;
      const grab = worldPoint(start);
      let dragging = false;
      let drop: DropTarget | null = null;
      track(
        (move) => {
          if (!draggable || (!dragging && !moved(move))) return;
          dragging = true;
          const point = screenPoint(move);
          const latest = mapRef.current;
          if (!point || !latest) return;
          const world = worldPoint(point);
          const zoom = useMapViewportStore.getState().viewport.zoom;
          drop = findDropTarget({
            tree: latest.tree,
            layout: latest.layout,
            kind: latest.kind,
            dragged: topicId,
            point: world,
            maxDistance: DROP_DISTANCE / zoom,
          });
          setGesture({
            ...IDLE,
            drag: {
              id: topicId,
              origin: { x: box.x + world.x - grab.x, y: box.y + world.y - grab.y },
              drop,
            },
          });
        },
        () => {
          setGesture(IDLE);
          // An invalid drop (no target, or one moveTo refuses) leaves the topic where it was.
          if (dragging && drop) moveTopicTo(topicId, drop.target);
          // A plain click on one topic of a multi-selection selects just that topic.
          if (!dragging) useMindMapStore.getState().select([topicId], topicId);
        },
      );
      return;
    }

    const picked = topicId ? null : structureOf(event.target);
    if (picked && evt.button === 0 && !evt.shiftKey) {
      store.selectStructure(picked);
      return;
    }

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
        if (!panned && !topicId && evt.button === 0) useMindMapStore.getState().select([], null);
      },
    );
  };

  const onDblClick = (event: KonvaEventObject<MouseEvent>) => {
    const topicId = topicIdOf(event.target);
    if (topicId) startEditingTopic(topicId);
  };

  return { gesture, onPointerDown, onDblClick };
}
