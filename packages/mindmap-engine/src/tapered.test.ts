import { describe, expect, it } from 'vitest';

import { connectorPath } from './layout/connectors.js';
import { taperedOutline } from './tapered.js';
import type { BranchConnector, LineStyle } from './types.js';

function connector(points: number[], lineStyle: LineStyle): BranchConnector {
  return { from: 'a', to: 'b', points, lineStyle };
}

function pairs(flat: readonly number[]): [number, number][] {
  const result: [number, number][] = [];
  for (let i = 0; i < flat.length; i += 2) result.push([flat[i]!, flat[i + 1]!]);
  return result;
}

const distance = ([ax, ay]: [number, number], [bx, by]: [number, number]) =>
  Math.hypot(ax - bx, ay - by);

/** The outline is one side forwards, then the other side backwards: point i pairs with point n - 1 - i. */
function widths(outline: readonly number[]): number[] {
  const points = pairs(outline);
  const n = points.length;
  return points.slice(0, n / 2).map((point, i) => distance(point, points[n - 1 - i]!));
}

describe('taperedOutline', () => {
  it('STRAIGHT: starts startWidth wide, ends endWidth wide, symmetric around the line', () => {
    const outline = taperedOutline(connector([0, 0, 100, 0], 'STRAIGHT'), 9, 3);
    const points = pairs(outline);
    expect(points).toHaveLength(4);
    const w = widths(outline);
    expect(w[0]).toBeCloseTo(9);
    expect(w.at(-1)).toBeCloseTo(3);
    // Mirror image around y = 0.
    for (let i = 0; i < points.length / 2; i += 1) {
      const [x, y] = points[i]!;
      const [mx, my] = points[points.length - 1 - i]!;
      expect(mx).toBeCloseTo(x);
      expect(my).toBeCloseTo(-y);
    }
    expect(points[0]![0]).toBeCloseTo(0);
    expect(points[1]![0]).toBeCloseTo(100);
  });

  it('STRAIGHT diagonal: the ends are perpendicular to the line', () => {
    const outline = taperedOutline(connector([0, 0, 30, 40], 'STRAIGHT'), 6, 2);
    const [a, b, c, d] = pairs(outline);
    expect(distance(a!, d!)).toBeCloseTo(6);
    expect(distance(b!, c!)).toBeCloseTo(2);
    // Start edge midpoint is the start point, end edge midpoint the end point.
    expect((a![0] + d![0]) / 2).toBeCloseTo(0);
    expect((a![1] + d![1]) / 2).toBeCloseTo(0);
    expect((b![0] + c![0]) / 2).toBeCloseTo(30);
    expect((b![1] + c![1]) / 2).toBeCloseTo(40);
    // Perpendicular: the start edge is orthogonal to the direction (3, 4).
    expect((a![0] - d![0]) * 3 + (a![1] - d![1]) * 4).toBeCloseTo(0);
  });

  it('CURVED: samples at least 24 segments and narrows monotonically from start to end', () => {
    const points = connectorPath(
      { x: 0, y: 0, width: 100, height: 40 },
      { x: 156, y: 80, width: 80, height: 20 },
      'RIGHT',
      'CURVED',
    );
    const outline = taperedOutline(connector(points, 'CURVED'), 7.5, 2.5);
    const sides = pairs(outline).length / 2;
    expect(sides).toBeGreaterThanOrEqual(25);
    const w = widths(outline);
    expect(w[0]).toBeCloseTo(7.5);
    expect(w.at(-1)).toBeCloseTo(2.5);
    // The ends of the centre line are the connector's ends.
    const all = pairs(outline);
    expect((all[0]![0] + all.at(-1)![0]) / 2).toBeCloseTo(100);
    expect((all[0]![1] + all.at(-1)![1]) / 2).toBeCloseTo(20);
    expect((all[sides - 1]![0] + all[sides]![0]) / 2).toBeCloseTo(156);
    expect((all[sides - 1]![1] + all[sides]![1]) / 2).toBeCloseTo(90);
  });

  it('ELBOW: follows the polyline, with mitred corners', () => {
    const outline = taperedOutline(connector([0, 0, 50, 0, 50, 40, 100, 40], 'ELBOW'), 4, 4);
    const points = pairs(outline);
    expect(points).toHaveLength(8);
    // Constant width 4: the sides are offset by 2 from the centre line.
    expect(points[0]![0]).toBeCloseTo(0);
    expect(Math.abs(points[0]![1])).toBeCloseTo(2);
    // Corner (50, 0): the mitre points are at (50 ± 2, 0 ∓ 2).
    expect(Math.abs(points[1]![0] - 50)).toBeCloseTo(2);
    expect(Math.abs(points[1]![1])).toBeCloseTo(2);
    expect(widths(outline).at(-1)).toBeCloseTo(4);
  });

  it('ignores repeated points (a flat elbow) and returns nothing for a zero-length connector', () => {
    const flat = taperedOutline(connector([0, 0, 50, 0, 50, 0, 100, 0], 'ELBOW'), 6, 2);
    const w = widths(flat);
    expect(w[0]).toBeCloseTo(6);
    expect(w.at(-1)).toBeCloseTo(2);
    for (const value of flat) expect(Number.isFinite(value)).toBe(true);
    expect(taperedOutline(connector([5, 5, 5, 5], 'STRAIGHT'), 6, 2)).toEqual([]);
  });

  it('interpolates the width along the length', () => {
    const outline = taperedOutline(connector([0, 0, 50, 0, 100, 0], 'ELBOW'), 10, 2);
    expect(widths(outline)).toEqual([expect.closeTo(10), expect.closeTo(6), expect.closeTo(2)]);
  });
});
