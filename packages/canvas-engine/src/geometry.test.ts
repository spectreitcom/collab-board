import { describe, expect, it } from 'vitest';

import {
  boundingRect,
  boxCenter,
  boxCorners,
  normalizeRotation,
  rectContainsPoint,
  rectContainsRect,
  rectFromPoints,
  rectsIntersect,
  rotatePoint,
  toLocal,
  unionRects,
  type Box,
} from './index.js';

function expectPoint(actual: { x: number; y: number }, x: number, y: number) {
  expect(actual.x).toBeCloseTo(x, 6);
  expect(actual.y).toBeCloseTo(y, 6);
}

describe('rotatePoint', () => {
  it('rotates clockwise (screen y axis points down) around an origin', () => {
    expectPoint(rotatePoint({ x: 10, y: 0 }, { x: 0, y: 0 }, 90), 0, 10);
    expectPoint(rotatePoint({ x: 2, y: 1 }, { x: 1, y: 1 }, 180), 0, 1);
  });
});

describe('normalizeRotation', () => {
  it('maps any angle into [0, 360)', () => {
    expect(normalizeRotation(370)).toBe(10);
    expect(normalizeRotation(-90)).toBe(270);
    expect(normalizeRotation(360)).toBe(0);
    expect(normalizeRotation(-0)).toBe(0);
  });
});

describe('box geometry (rotation around the top-left corner, like Konva)', () => {
  const box: Box = { x: 100, y: 100, width: 40, height: 20, rotation: 90 };

  it('returns corners in world space', () => {
    const [tl, tr, br, bl] = boxCorners(box);
    expectPoint(tl, 100, 100);
    expectPoint(tr, 100, 140);
    expectPoint(br, 80, 140);
    expectPoint(bl, 80, 100);
  });

  it('returns the rotated centre', () => {
    expectPoint(boxCenter(box), 90, 120);
  });

  it('computes the axis-aligned bounding rectangle of a rotated box', () => {
    const rect = boundingRect(box);
    expect(rect.x).toBeCloseTo(80);
    expect(rect.y).toBeCloseTo(100);
    expect(rect.width).toBeCloseTo(20);
    expect(rect.height).toBeCloseTo(40);
  });

  it('keeps unrotated boxes unchanged', () => {
    expect(boundingRect({ x: -5, y: 3, width: 10, height: 4, rotation: 0 })).toEqual({
      x: -5,
      y: 3,
      width: 10,
      height: 4,
    });
  });

  it('converts world points into element-local coordinates', () => {
    expectPoint(toLocal({ x: 90, y: 110 }, box), 10, 10);
  });
});

describe('rectangles', () => {
  it('builds a normalized rectangle from two drag points', () => {
    expect(rectFromPoints({ x: 10, y: 50 }, { x: -10, y: 20 })).toEqual({
      x: -10,
      y: 20,
      width: 20,
      height: 30,
    });
  });

  it('unions rectangles and returns null for none', () => {
    expect(
      unionRects([
        { x: 0, y: 0, width: 10, height: 10 },
        { x: -5, y: 5, width: 10, height: 20 },
      ]),
    ).toEqual({ x: -5, y: 0, width: 15, height: 25 });
    expect(unionRects([])).toBeNull();
  });

  it('tests intersection and containment', () => {
    const a = { x: 0, y: 0, width: 10, height: 10 };
    expect(rectsIntersect(a, { x: 9, y: 9, width: 5, height: 5 })).toBe(true);
    expect(rectsIntersect(a, { x: 11, y: 0, width: 5, height: 5 })).toBe(false);
    expect(rectContainsRect(a, { x: 1, y: 1, width: 2, height: 2 })).toBe(true);
    expect(rectContainsRect(a, { x: 5, y: 5, width: 10, height: 2 })).toBe(false);
    expect(rectContainsPoint(a, { x: 10, y: 0 })).toBe(true);
    expect(rectContainsPoint(a, { x: 10.1, y: 0 })).toBe(false);
  });
});
