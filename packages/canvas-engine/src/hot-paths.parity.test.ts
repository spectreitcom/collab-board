import { describe, expect, it } from 'vitest';

import {
  anchorPoint,
  connectorRoute,
  resolveConnector,
  type AnchorSide,
  type ConnectorEnd,
  type ResolvedConnector,
} from './connector.js';
import { boundingRect, boxCorners, rectsIntersect, rotatePoint } from './geometry.js';
import { hitTestBox, idsInRect } from './hit-test.js';
import { cullTargets, SceneIndex } from './scene.js';
import { snapToElements, type SnapGuide } from './snapping.js';
import type { Box, HitTarget, Point, Rect } from './types.js';

/*
 * The hot paths were rewritten without intermediate allocations (TS optimisation after the W0 measurements). These
 * tests pin them to the previous, straightforward implementations on random boards: results must be identical.
 */

function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function boxes(n: number, seed: number): Box[] {
  const rnd = random(seed);
  return Array.from({ length: n }, () => ({
    x: rnd() * 4000 - 2000,
    y: rnd() * 4000 - 2000,
    width: rnd() < 0.05 ? 0 : 1 + rnd() * 300,
    height: 1 + rnd() * 200,
    rotation: rnd() < 0.3 ? [90, 180, 360, -45, rnd() * 360][Math.floor(rnd() * 5)]! : 0,
  }));
}

const targetsOf = (list: Box[]): HitTarget[] => list.map((box, i) => ({ id: `t${i}`, box }));

// --- previous implementations ------------------------------------------------------------------------------------

function boundingRectBefore(box: Box): Rect {
  if (box.rotation % 360 === 0) return { x: box.x, y: box.y, width: box.width, height: box.height };
  const corners = boxCorners(box);
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return { x: minX, y: minY, width: Math.max(...xs) - minX, height: Math.max(...ys) - minY };
}

function snapBefore(moving: Rect, others: readonly Rect[], threshold: number) {
  const stops = (r: Rect, axis: 'x' | 'y') =>
    axis === 'x'
      ? [r.x, r.x + r.width / 2, r.x + r.width]
      : [r.y, r.y + r.height / 2, r.y + r.height];
  const best = (ms: number[], ts: number[]) => {
    let result: number | null = null;
    for (const m of ms)
      for (const t of ts) {
        const o = t - m;
        if (Math.abs(o) <= threshold && (result === null || Math.abs(o) < Math.abs(result)))
          result = o;
      }
    return result;
  };
  if (others.length === 0) return { dx: 0, dy: 0, guides: [] };
  const dx =
    best(
      stops(moving, 'x'),
      others.flatMap((r) => stops(r, 'x')),
    ) ?? 0;
  const dy =
    best(
      stops(moving, 'y'),
      others.flatMap((r) => stops(r, 'y')),
    ) ?? 0;
  const rect = { ...moving, x: moving.x + dx, y: moving.y + dy };
  const guides: SnapGuide[] = [];
  for (const axis of ['x', 'y'] as const) {
    for (const position of stops(rect, axis)) {
      const aligned = others.filter((o) =>
        stops(o, axis).some((s) => Math.abs(s - position) < 0.01),
      );
      if (aligned.length === 0) continue;
      const span = [rect, ...aligned];
      guides.push(
        axis === 'x'
          ? {
              orientation: 'vertical',
              position,
              from: Math.min(...span.map((r) => r.y)),
              to: Math.max(...span.map((r) => r.y + r.height)),
            }
          : {
              orientation: 'horizontal',
              position,
              from: Math.min(...span.map((r) => r.x)),
              to: Math.max(...span.map((r) => r.x + r.width)),
            },
      );
    }
  }
  return { dx, dy, guides };
}

function resolveBefore(
  source: ConnectorEnd,
  target: ConnectorEnd,
  loop: boolean,
): ResolvedConnector {
  const unit = (v: Point): Point | null => {
    const l = Math.hypot(v.x, v.y);
    return l === 0 ? null : { x: v.x / l, y: v.y / l };
  };
  const candidates = (end: ConnectorEnd) => {
    if (!end.box) return [{ point: end.point, direction: null as Point | null }];
    const box = end.box;
    if (end.row) {
      const y = box.y + end.row.top + end.row.height / 2;
      const right = {
        point: { x: box.x + (end.row.right ?? box.width), y },
        direction: { x: 1, y: 0 },
      };
      return loop
        ? [right]
        : [{ point: { x: box.x + (end.row.left ?? 0), y }, direction: { x: -1, y: 0 } }, right];
    }
    const centre = rotatePoint(
      { x: box.x + box.width / 2, y: box.y + box.height / 2 },
      { x: box.x, y: box.y },
      box.rotation,
    );
    const sides: AnchorSide[] =
      end.anchor === 'auto' ? ['top', 'right', 'bottom', 'left'] : [end.anchor];
    return sides.map((side) => {
      const point = anchorPoint(box, side);
      return { point, direction: unit({ x: point.x - centre.x, y: point.y - centre.y }) };
    });
  };
  let best: ResolvedConnector = {
    start: source.point,
    end: target.point,
    startDirection: null,
    endDirection: null,
  };
  let bestDistance = Infinity;
  for (const s of candidates(source))
    for (const e of candidates(target)) {
      const d = Math.hypot(e.point.x - s.point.x, e.point.y - s.point.y);
      if (d < bestDistance) {
        bestDistance = d;
        best = {
          start: s.point,
          end: e.point,
          startDirection: s.direction,
          endDirection: e.direction,
        };
      }
    }
  return best;
}

function orthogonalBefore({
  start,
  end,
  startDirection,
  endDirection,
}: ResolvedConnector): number[] {
  const towards = (from: Point, to: Point): Point => {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    return Math.abs(dx) >= Math.abs(dy)
      ? { x: dx < 0 ? -1 : 1, y: 0 }
      : { x: 0, y: dy < 0 ? -1 : 1 };
  };
  const aligned = (d: Point): Point =>
    Math.abs(d.x) >= Math.abs(d.y)
      ? { x: Math.sign(d.x) || 1, y: 0 }
      : { x: 0, y: Math.sign(d.y) || 1 };
  const a = aligned(startDirection ?? towards(start, end));
  const b = aligned(endDirection ?? towards(end, start));
  const p1 = { x: start.x + a.x * 24, y: start.y + a.y * 24 };
  const p2 = { x: end.x + b.x * 24, y: end.y + b.y * 24 };
  let middle: Point[];
  if (a.y === 0 && b.y === 0)
    middle = [
      { x: (p1.x + p2.x) / 2, y: p1.y },
      { x: (p1.x + p2.x) / 2, y: p2.y },
    ];
  else if (a.y !== 0 && b.y !== 0)
    middle = [
      { x: p1.x, y: (p1.y + p2.y) / 2 },
      { x: p2.x, y: (p1.y + p2.y) / 2 },
    ];
  else if (a.y === 0) middle = [{ x: p2.x, y: p1.y }];
  else middle = [{ x: p1.x, y: p2.y }];
  const result: Point[] = [];
  for (const point of [start, p1, ...middle, p2, end]) {
    const last = result[result.length - 1];
    if (last && Math.abs(last.x - point.x) < 1e-9 && Math.abs(last.y - point.y) < 1e-9) continue;
    const before = result[result.length - 2];
    if (
      before &&
      last &&
      Math.abs(
        (last.x - before.x) * (point.y - before.y) - (last.y - before.y) * (point.x - before.x),
      ) < 1e-9
    )
      result.pop();
    result.push(point);
  }
  return result.flatMap((p) => [p.x, p.y]);
}

// --- parity --------------------------------------------------------------------------------------------------------

describe('hot paths keep the results of the previous implementations', () => {
  const list = boxes(2000, 7);
  const targets = targetsOf(list);
  const views: Rect[] = Array.from({ length: 40 }, (_, i) => ({
    x: Math.cos(i) * 1500 - 400,
    y: Math.sin(i) * 1500 - 300,
    width: 200 + i * 40,
    height: 150 + i * 25,
  }));

  it('boundingRect', () => {
    for (const box of list) expect(boundingRect(box)).toEqual(boundingRectBefore(box));
  });

  it('cullTargets, idsInRect and SceneIndex', () => {
    const index = SceneIndex.from(targets);
    expect(index.size).toBe(targets.length);
    for (const view of views) {
      const before = targets
        .filter((t) => rectsIntersect(view, boundingRectBefore(t.box)))
        .map((t) => t.id);
      expect(cullTargets(targets, view)).toEqual(before);
      expect(idsInRect(view, targets)).toEqual(before);
      expect(index.intersecting(view)).toEqual(before);
      expect(index.cull(view, 30)).toEqual(cullTargets(targets, view, 30));
    }
  });

  it('hitTestBox', () => {
    const rnd = random(3);
    for (const box of list.slice(0, 300)) {
      for (let k = 0; k < 10; k++) {
        const point = { x: box.x + rnd() * 400 - 100, y: box.y + rnd() * 300 - 100 };
        const local = rotatePoint(point, { x: box.x, y: box.y }, -box.rotation);
        const x = local.x - box.x + 2;
        const y = local.y - box.y + 2;
        const inside = x >= 0 && y >= 0 && x <= box.width + 4 && y <= box.height + 4;
        expect(hitTestBox(point, box, 'rect', 2)).toBe(inside);
      }
    }
  });

  it('snapToElements', () => {
    const rects = list.slice(0, 200).map(boundingRectBefore);
    // Some exact alignments so that guides and ties occur.
    rects.push({ ...rects[0]!, y: rects[0]!.y + 500 }, { ...rects[1]!, x: rects[1]!.x - 300 });
    const rnd = random(11);
    for (let k = 0; k < 200; k++) {
      const base = rects[k % rects.length]!;
      const moving = {
        x: base.x + rnd() * 12 - 6,
        y: base.y + rnd() * 12 - 6,
        width: 120,
        height: 80,
      };
      expect(snapToElements(moving, rects, 6)).toEqual(snapBefore(moving, rects, 6));
    }
  });

  it('resolveConnector and orthogonal routes', () => {
    const anchors = ['auto', 'auto', 'top', 'right', 'bottom', 'left'] as const;
    const rnd = random(5);
    for (let i = 0; i + 1 < 600; i += 2) {
      const end = (box: Box): ConnectorEnd => {
        const r = rnd();
        if (r < 0.1) return { box: null, anchor: 'auto', point: { x: box.x, y: box.y } };
        if (r < 0.2)
          return { box, anchor: 'auto', point: { x: 0, y: 0 }, row: { top: 10, height: 20 } };
        return { box, anchor: anchors[Math.floor(rnd() * anchors.length)]!, point: { x: 0, y: 0 } };
      };
      const source = end(list[i]!);
      const target = rnd() < 0.05 ? { ...source } : end(list[i + 1]!);
      const loop = !!source.row && !!target.row && source.box === target.box;
      const resolved = resolveConnector(source, target);
      expect(resolved).toEqual(resolveBefore(source, target, loop));
      expect(connectorRoute(resolved, 'orthogonal').points).toEqual(orthogonalBefore(resolved));
    }
  });
});
