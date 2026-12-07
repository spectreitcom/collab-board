import { rotatePoint } from './geometry.js';
import type { Box, Point, Rect } from './types.js';

export type AnchorSide = 'top' | 'right' | 'bottom' | 'left';
export type Anchor = AnchorSide | 'auto';

const SIDES: AnchorSide[] = ['top', 'right', 'bottom', 'left'];

/** World position of the midpoint of a box side (rotation-aware). */
export function anchorPoint(box: Box, side: AnchorSide): Point {
  return rotatePoint(
    { x: box.x + anchorLocalX(box, side), y: box.y + anchorLocalY(box, side) },
    { x: box.x, y: box.y },
    box.rotation,
  );
}

function anchorLocalX(box: Box, side: AnchorSide): number {
  return side === 'right' ? box.width : side === 'left' ? 0 : box.width / 2;
}

function anchorLocalY(box: Box, side: AnchorSide): number {
  return side === 'bottom' ? box.height : side === 'top' ? 0 : box.height / 2;
}

export interface ConnectorEnd {
  /** Attached element box, or null for a free end. */
  box: Box | null;
  anchor: Anchor;
  /** Position of a free end. */
  point: Point;
  /**
   * Column row of an ER entity (or the height of a sequence message on a lifeline): offset from the box top (local).
   * Candidates are then the points at the row's vertical centre, at `left` / `right` (local x; default: the box
   * edges). Entities and lifelines are never rotated, so rotation is ignored for rows.
   */
  row?: { top: number; height: number; left?: number; right?: number };
}

export interface ResolvedConnector {
  start: Point;
  end: Point;
  /** Outward direction of the element side each end is attached to (unit vector), or null for free ends. */
  startDirection: Point | null;
  endDirection: Point | null;
}

/**
 * Candidate end points of one connector end, in scratch buffers (`resolveConnector` runs for every connector on each
 * scene change, so it does not allocate per candidate). Same arithmetic as `anchorPoint` / `rotatePoint`.
 */
class Candidates {
  readonly x = new Float64Array(4);
  readonly y = new Float64Array(4);
  readonly dx = new Float64Array(4);
  readonly dy = new Float64Array(4);
  /** 1 when the candidate has an outward direction. */
  readonly directed = new Uint8Array(4);
  count = 0;

  private push(x: number, y: number, dx: number, dy: number, directed: boolean): void {
    const i = this.count++;
    this.x[i] = x;
    this.y[i] = y;
    this.dx[i] = dx;
    this.dy[i] = dy;
    this.directed[i] = directed ? 1 : 0;
  }

  fill(end: ConnectorEnd, forceRight: boolean): void {
    this.count = 0;
    const box = end.box;
    if (!box) {
      this.push(end.point.x, end.point.y, 0, 0, false);
      return;
    }
    if (end.row) {
      const y = box.y + end.row.top + end.row.height / 2;
      if (!forceRight) this.push(box.x + (end.row.left ?? 0), y, -1, 0, true);
      this.push(box.x + (end.row.right ?? box.width), y, 1, 0, true);
      return;
    }
    const rotated = box.rotation !== 0;
    const rad = box.rotation * DEG_TO_RAD;
    const cos = rotated ? Math.cos(rad) : 1;
    const sin = rotated ? Math.sin(rad) : 0;
    const rotX = (px: number, py: number) =>
      rotated ? box.x + (px - box.x) * cos - (py - box.y) * sin : px;
    const rotY = (px: number, py: number) =>
      rotated ? box.y + (px - box.x) * sin + (py - box.y) * cos : py;
    const mx = box.x + box.width / 2;
    const my = box.y + box.height / 2;
    const cx = rotX(mx, my);
    const cy = rotY(mx, my);
    for (const side of end.anchor === 'auto' ? SIDES : [end.anchor]) {
      const px = box.x + anchorLocalX(box, side);
      const py = box.y + anchorLocalY(box, side);
      const x = rotX(px, py);
      const y = rotY(px, py);
      const vx = x - cx;
      const vy = y - cy;
      const length = Math.hypot(vx, vy);
      this.push(x, y, vx / length, vy / length, length !== 0);
    }
  }
}

const DEG_TO_RAD = Math.PI / 180;
const sourceCandidates = new Candidates();
const targetCandidates = new Candidates();

/** A relation between two different rows of the same entity (both ends carry a row, boxes equal by value). */
export function isSelfLoop(source: ConnectorEnd, target: ConnectorEnd): boolean {
  const a = source.box;
  const b = target.box;
  return (
    !!source.row &&
    !!target.row &&
    !!a &&
    !!b &&
    a.x === b.x &&
    a.y === b.y &&
    a.width === b.width &&
    a.height === b.height
  );
}

/** Connector end points: `auto` anchors pick the closest pair of side midpoints. Self-loops use the right side. */
export function resolveConnector(source: ConnectorEnd, target: ConnectorEnd): ResolvedConnector {
  const loop = isSelfLoop(source, target);
  const a = sourceCandidates;
  const b = targetCandidates;
  a.fill(source, loop);
  b.fill(target, loop);
  let bestI = -1;
  let bestJ = -1;
  let bestDistance = Infinity;
  for (let i = 0; i < a.count; i++) {
    for (let j = 0; j < b.count; j++) {
      const distance = Math.hypot(b.x[j]! - a.x[i]!, b.y[j]! - a.y[i]!);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestI = i;
        bestJ = j;
      }
    }
  }
  if (bestI < 0) {
    return { start: source.point, end: target.point, startDirection: null, endDirection: null };
  }
  return {
    start: source.box ? { x: a.x[bestI]!, y: a.y[bestI]! } : source.point,
    end: target.box ? { x: b.x[bestJ]!, y: b.y[bestJ]! } : target.point,
    startDirection: a.directed[bestI] ? { x: a.dx[bestI]!, y: a.dy[bestI]! } : null,
    endDirection: b.directed[bestJ] ? { x: b.dx[bestJ]!, y: b.dy[bestJ]! } : null,
  };
}

export type ConnectorRouting = 'straight' | 'orthogonal' | 'curved';

export interface ConnectorRoute {
  /** Flat `[x0, y0, x1, y1, …]` world points; for curves: start, two control points, end (cubic bezier). */
  points: number[];
  bezier: boolean;
}

/** Axis-aligned direction from `from` towards `to` (horizontal on ties). */
function towards(from: Point, to: Point): Point {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) >= Math.abs(dy)) return { x: dx < 0 ? -1 : 1, y: 0 };
  return { x: 0, y: dy < 0 ? -1 : 1 };
}

function axisAligned(direction: Point): Point {
  if (Math.abs(direction.x) >= Math.abs(direction.y))
    return { x: Math.sign(direction.x) || 1, y: 0 };
  return { x: 0, y: Math.sign(direction.y) || 1 };
}

/** Distance (world units) an orthogonal route leaves an element before its first turn. */
export const ORTHOGONAL_MARGIN = 24;

/** Loop leaving the right side out by `ORTHOGONAL_MARGIN` with a vertical join, whatever the routing setting. */
export function selfLoopRoute(resolved: ResolvedConnector): ConnectorRoute {
  const { start, end } = resolved;
  const x = Math.max(start.x, end.x) + ORTHOGONAL_MARGIN;
  return { points: [start.x, start.y, x, start.y, x, end.y, end.x, end.y], bezier: false };
}

/**
 * Route between resolved ends (spec 10.6: straight for the MVP, orthogonal and curved in later iterations). Free ends
 * leave towards the other end.
 */
export function connectorRoute(
  resolved: ResolvedConnector,
  routing: ConnectorRouting,
): ConnectorRoute {
  const { start, end } = resolved;
  if (routing === 'straight') return { points: [start.x, start.y, end.x, end.y], bezier: false };
  const d1 = resolved.startDirection ?? towards(start, end);
  const d2 = resolved.endDirection ?? towards(end, start);
  if (routing === 'curved') {
    const reach = Math.max(40, Math.hypot(end.x - start.x, end.y - start.y) * 0.4);
    return {
      points: [
        start.x,
        start.y,
        start.x + d1.x * reach,
        start.y + d1.y * reach,
        end.x + d2.x * reach,
        end.y + d2.y * reach,
        end.x,
        end.y,
      ],
      bezier: true,
    };
  }
  const a = axisAligned(d1);
  const b = axisAligned(d2);
  const p1 = { x: start.x + a.x * ORTHOGONAL_MARGIN, y: start.y + a.y * ORTHOGONAL_MARGIN };
  const p2 = { x: end.x + b.x * ORTHOGONAL_MARGIN, y: end.y + b.y * ORTHOGONAL_MARGIN };
  const startHorizontal = a.y === 0;
  const endHorizontal = b.y === 0;
  const points: number[] = [];
  appendOrthogonal(points, start.x, start.y);
  appendOrthogonal(points, p1.x, p1.y);
  if (startHorizontal && endHorizontal) {
    const x = (p1.x + p2.x) / 2;
    appendOrthogonal(points, x, p1.y);
    appendOrthogonal(points, x, p2.y);
  } else if (!startHorizontal && !endHorizontal) {
    const y = (p1.y + p2.y) / 2;
    appendOrthogonal(points, p1.x, y);
    appendOrthogonal(points, p2.x, y);
  } else if (startHorizontal) {
    appendOrthogonal(points, p2.x, p1.y);
  } else {
    appendOrthogonal(points, p1.x, p2.y);
  }
  appendOrthogonal(points, p2.x, p2.y);
  appendOrthogonal(points, end.x, end.y);
  return { points, bezier: false };
}

/** Appends a point to a flat route, dropping repeated and collinear points (the ends are kept). */
function appendOrthogonal(points: number[], x: number, y: number): void {
  const n = points.length;
  if (n >= 2) {
    const lastX = points[n - 2]!;
    const lastY = points[n - 1]!;
    if (Math.abs(lastX - x) < 1e-9 && Math.abs(lastY - y) < 1e-9) return;
    if (n >= 4) {
      const beforeX = points[n - 4]!;
      const beforeY = points[n - 3]!;
      const collinear =
        Math.abs((lastX - beforeX) * (y - beforeY) - (lastY - beforeY) * (x - beforeX)) < 1e-9;
      if (collinear) points.length = n - 2;
    }
  }
  points.push(x, y);
}

/** Bounding box of a route (control points included), at least one unit wide and high. */
export function routeBounds(points: readonly number[]): Rect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i + 1 < points.length; i += 2) {
    minX = Math.min(minX, points[i]!);
    maxX = Math.max(maxX, points[i]!);
    minY = Math.min(minY, points[i + 1]!);
    maxY = Math.max(maxY, points[i + 1]!);
  }
  return { x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) };
}

/** Bounding box of a connector, at least one unit wide and high (contracts require positive sizes). */
export function connectorBounds(start: Point, end: Point): Rect {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.max(1, Math.abs(end.x - start.x)),
    height: Math.max(1, Math.abs(end.y - start.y)),
  };
}
