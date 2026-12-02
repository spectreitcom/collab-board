import { describe, expect, it } from 'vitest';

import {
  flattenRoute,
  labelPosition,
  nearestLabelSlot,
  outwardDirection,
  pointAtDistance,
  polylineLength,
  trimPolyline,
} from './connector-path.js';
import type { Point } from './types.js';

const p = (x: number, y: number): Point => ({ x, y });

function expectPoint(actual: Point, expected: Point) {
  expect(actual.x).toBeCloseTo(expected.x, 6);
  expect(actual.y).toBeCloseTo(expected.y, 6);
}

describe('flattenRoute', () => {
  it('keeps polyline points', () => {
    expect(flattenRoute({ points: [0, 0, 10, 0, 10, 10], bezier: false })).toEqual([
      p(0, 0),
      p(10, 0),
      p(10, 10),
    ]);
  });

  it('samples a bezier from start to end', () => {
    const points = flattenRoute({ points: [0, 0, 0, 50, 100, 50, 100, 0], bezier: true });
    expect(points).toHaveLength(25);
    expect(points[0]).toEqual(p(0, 0));
    expectPoint(points[24]!, p(100, 0));
    expectPoint(points[12]!, p(50, 37.5));
  });
});

describe('pointAtDistance', () => {
  const route = [p(0, 0), p(10, 0), p(10, 10)];

  it('clamps and interpolates', () => {
    expect(polylineLength(route)).toBe(20);
    expect(pointAtDistance(route, 5)).toEqual({ point: p(5, 0), direction: p(1, 0) });
    expect(pointAtDistance(route, 15)).toEqual({ point: p(10, 5), direction: p(0, 1) });
    expect(pointAtDistance(route, -3).point).toEqual(p(0, 0));
    expect(pointAtDistance(route, 99).point).toEqual(p(10, 10));
  });

  it('handles degenerate polylines', () => {
    const flat = [p(3, 3), p(3, 3)];
    expect(pointAtDistance(flat, 1)).toEqual({ point: p(3, 3), direction: p(1, 0) });
    expect(outwardDirection(flat, 'end')).toEqual(p(1, 0));
    expect(outwardDirection(flat, 'start')).toEqual(p(-1, 0));
    for (const slot of ['start', 'middle', 'end'] as const) {
      const at = labelPosition(flat, slot);
      expect(Number.isFinite(at.x) && Number.isFinite(at.y)).toBe(true);
    }
    expect(trimPolyline(flat, 5, 5)).toEqual([p(3, 3), p(3, 3)]);
    expect(nearestLabelSlot(flat, p(0, 0))).toBe('middle');
  });

  it('skips repeated points when finding directions', () => {
    const route2 = [p(0, 0), p(0, 0), p(0, 10), p(0, 10)];
    expectPoint(outwardDirection(route2, 'start'), p(0, -1));
    expectPoint(outwardDirection(route2, 'end'), p(0, 1));
  });
});

describe('trimPolyline', () => {
  it('removes length from each end', () => {
    expect(trimPolyline([p(0, 0), p(100, 0)], 10, 20)).toEqual([p(10, 0), p(80, 0)]);
    expect(trimPolyline([p(0, 0), p(10, 0), p(10, 10)], 15, 0)).toEqual([p(10, 5), p(10, 10)]);
  });

  it('collapses to one point when the insets overlap', () => {
    expect(trimPolyline([p(0, 0), p(100, 0)], 60, 60)).toEqual([p(50, 0), p(50, 0)]);
    expect(trimPolyline([p(0, 0), p(100, 0)], 0, 200)).toEqual([p(0, 0), p(0, 0)]);
  });
});

describe('labels', () => {
  it('places labels along the route', () => {
    const line = [p(0, 0), p(100, 0)];
    expect(labelPosition(line, 'middle')).toEqual(p(50, 0));
    expectPoint(labelPosition(line, 'start'), p(22, -12));
    expectPoint(labelPosition(line, 'end'), p(78, -12));
    expectPoint(labelPosition([p(0, 0), p(20, 0)], 'start'), p(10, -12));
  });

  it('finds the nearest label slot', () => {
    const line = [p(0, 0), p(90, 0)];
    expect(nearestLabelSlot(line, p(10, 5))).toBe('start');
    expect(nearestLabelSlot(line, p(45, -8))).toBe('middle');
    expect(nearestLabelSlot(line, p(85, 0))).toBe('end');
    expect(nearestLabelSlot([p(0, 0), p(30, 0), p(30, 60)], p(35, 55))).toBe('end');
  });
});
