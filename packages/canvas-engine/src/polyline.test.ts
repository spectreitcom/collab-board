import { describe, expect, it } from 'vitest';

import {
  distanceToPolyline,
  flatToPoints,
  pointsBounds,
  pointsToFlat,
  scaleFlatPoints,
  simplifyPolyline,
} from './index.js';

describe('simplifyPolyline', () => {
  it('drops points closer than the tolerance to the simplified line', () => {
    const line = [
      { x: 0, y: 0 },
      { x: 5, y: 0.2 },
      { x: 10, y: -0.1 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
    ];
    expect(simplifyPolyline(line, 1)).toEqual([
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
    ]);
  });

  it('keeps short lines unchanged', () => {
    const two = [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ];
    expect(simplifyPolyline(two, 5)).toEqual(two);
  });
});

describe('flat point helpers', () => {
  it('converts between point objects and flat arrays', () => {
    const points = [
      { x: 1, y: 2 },
      { x: 3, y: 4 },
    ];
    expect(pointsToFlat(points)).toEqual([1, 2, 3, 4]);
    expect(flatToPoints([1, 2, 3, 4])).toEqual(points);
  });

  it('computes bounds and scales points', () => {
    expect(pointsBounds([5, -2, -3, 8, 0, 0])).toEqual({ x: -3, y: -2, width: 8, height: 10 });
    expect(scaleFlatPoints([1, 2, 3, 4], 2, 0.5)).toEqual([2, 1, 6, 2]);
  });
});

describe('distanceToPolyline', () => {
  const flat = [0, 0, 10, 0, 10, 10];

  it('measures the distance to the nearest segment', () => {
    expect(distanceToPolyline({ x: 5, y: 3 }, flat)).toBeCloseTo(3);
    expect(distanceToPolyline({ x: 13, y: 5 }, flat)).toBeCloseTo(3);
    expect(distanceToPolyline({ x: -3, y: -4 }, flat)).toBeCloseTo(5);
  });

  it('handles single points', () => {
    expect(distanceToPolyline({ x: 3, y: 4 }, [0, 0])).toBeCloseTo(5);
  });
});
