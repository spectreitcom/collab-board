import { type FrameElement, type Lane, POOL_MAX_LANES } from '@board/contracts';
import { ELEMENT_MAX_SIZE } from '@board/contracts';

import { breakUndoMerge } from '../history/history-store';
import { useCanvasStore } from '../stores';
import { canEdit, refreshFrameMembership, updateElements } from './editor-commands';
import { newUmlMemberId } from './element-model';
import { bandsOf } from './pool-layout';

/** Smallest lane height (world units) the panel accepts. */
export const LANE_MIN_HEIGHT = 20;

function poolOf(id: string): (FrameElement & { properties: { lanes: Lane[] } }) | null {
  if (!canEdit()) return null;
  const element = useCanvasStore.getState().elements[id];
  if (element?.type !== 'FRAME' || !element.properties.lanes) return null;
  return element as FrameElement & { properties: { lanes: Lane[] } };
}

/**
 * Writes lanes whose sizes are their heights, and the pool height as their sum — one undo step. Frame membership is
 * refreshed when the pool's box changed.
 */
function commitHeights(pool: FrameElement, lanes: Lane[]): void {
  const height = Math.min(
    ELEMENT_MAX_SIZE,
    lanes.reduce((sum, lane) => sum + lane.size, 0),
  );
  breakUndoMerge();
  updateElements({ [pool.id]: { height, properties: { lanes } } });
  if (height !== pool.height) refreshFrameMembership();
  breakUndoMerge();
}

/** The lanes with `size` set to each lane's current height. */
function lanesAtHeights(pool: FrameElement & { properties: { lanes: Lane[] } }): Lane[] {
  const heights = new Map(bandsOf(pool).map((band) => [band.id, band.height]));
  return pool.properties.lanes.map((lane) => ({
    ...lane,
    size: heights.get(lane.id) ?? lane.size,
  }));
}

export function renameLane(id: string, laneId: string, name: string): void {
  const pool = poolOf(id);
  const lane = pool?.properties.lanes.find((l) => l.id === laneId);
  if (!pool || !lane || lane.name === name) return;
  breakUndoMerge();
  updateElements({
    [id]: {
      properties: {
        lanes: pool.properties.lanes.map((l) => (l.id === laneId ? { ...l, name } : l)),
      },
    },
  });
  breakUndoMerge();
}

/** Sets a lane's height; the other lanes keep theirs, so the pool grows or shrinks by the difference. */
export function setLaneHeight(id: string, laneId: string, height: number): void {
  const pool = poolOf(id);
  if (!pool || !Number.isFinite(height)) return;
  const lanes = lanesAtHeights(pool);
  const lane = lanes.find((l) => l.id === laneId);
  const size = Math.max(LANE_MIN_HEIGHT, height);
  if (!lane || Math.abs(lane.size - size) < 0.5) return;
  commitHeights(
    pool,
    lanes.map((l) => (l.id === laneId ? { ...l, size } : l)),
  );
}

/** Adds a lane at the bottom with the average lane height; the pool grows by it. Returns its id ('' when full). */
export function addLane(id: string): string {
  const pool = poolOf(id);
  if (!pool || pool.properties.lanes.length >= POOL_MAX_LANES) return '';
  const lanes = lanesAtHeights(pool);
  const size = pool.height / lanes.length;
  const lane = { id: newUmlMemberId(), name: `Lane ${lanes.length + 1}`, size };
  commitHeights(pool, [...lanes, lane]);
  return lane.id;
}

/** Deletes a lane (never the last one); the pool shrinks by its height. */
export function deleteLane(id: string, laneId: string): void {
  const pool = poolOf(id);
  if (!pool || pool.properties.lanes.length <= 1) return;
  const lanes = lanesAtHeights(pool);
  if (!lanes.some((l) => l.id === laneId)) return;
  commitHeights(
    pool,
    lanes.filter((l) => l.id !== laneId),
  );
}

/** Moves a lane up (-1) or down (+1); the pool keeps its height. */
export function moveLane(id: string, laneId: string, direction: -1 | 1): void {
  const pool = poolOf(id);
  if (!pool) return;
  const lanes = [...pool.properties.lanes];
  const index = lanes.findIndex((l) => l.id === laneId);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= lanes.length) return;
  [lanes[index], lanes[target]] = [lanes[target]!, lanes[index]!];
  breakUndoMerge();
  updateElements({ [id]: { properties: { lanes } } });
  breakUndoMerge();
}
