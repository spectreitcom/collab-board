import type { TopicShape } from '@board/mindmap-engine';
import { describe, expect, it } from 'vitest';

import { shapeBox, shapeOutline } from './topic-shapes';

const SHAPES: readonly TopicShape[] = [
  'RECT',
  'ROUNDED',
  'ELLIPSE',
  'UNDERLINE',
  'NONE',
  'DIAMOND',
  'HEXAGON',
  'CAPSULE',
  'PARALLELOGRAM',
  'CLOUD',
];
const CONTENTS = [
  { width: 40, height: 18 },
  { width: 300, height: 21 },
  { width: 120, height: 120 },
  { width: 60, height: 200 },
];
const PADDING = { x: 10, y: 6 };

/** Ray casting: is (x, y) strictly inside the closed polygon `points` ([x0, y0, x1, y1, …])? */
function inside(points: readonly number[], x: number, y: number): boolean {
  let result = false;
  const n = points.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = points[2 * i]!;
    const yi = points[2 * i + 1]!;
    const xj = points[2 * j]!;
    const yj = points[2 * j + 1]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) result = !result;
  }
  return result;
}

describe('shapeBox / shapeOutline', () => {
  it.each(SHAPES)('%s: the content rectangle lies inside the outline', (shape) => {
    for (const content of CONTENTS) {
      const box = shapeBox(shape, content.width, content.height, PADDING);
      const { points } = shapeOutline(shape, box.width, box.height);
      expect(points.length).toBeGreaterThanOrEqual(6);
      const corners = [
        [box.contentX, box.contentY],
        [box.contentX + content.width, box.contentY],
        [box.contentX, box.contentY + content.height],
        [box.contentX + content.width, box.contentY + content.height],
      ] as const;
      for (const [x, y] of corners) expect(inside(points, x, y), `${shape} ${x},${y}`).toBe(true);
      // The outline stays within the box.
      for (let i = 0; i < points.length; i += 2) {
        expect(points[i]).toBeGreaterThanOrEqual(-1e-9);
        expect(points[i]).toBeLessThanOrEqual(box.width + 1e-9);
        expect(points[i + 1]).toBeGreaterThanOrEqual(-1e-9);
        expect(points[i + 1]).toBeLessThanOrEqual(box.height + 1e-9);
      }
    }
  });

  it('centres the content and gives whole-pixel boxes', () => {
    for (const shape of SHAPES) {
      const box = shapeBox(shape, 41, 19, PADDING);
      expect(Number.isInteger(box.width) && Number.isInteger(box.height)).toBe(true);
      expect(box.contentX).toBeCloseTo((box.width - 41) / 2);
      expect(box.contentY).toBeCloseTo((box.height - 19) / 2);
    }
  });

  it('keeps the sizes of the earlier shapes (rectangles: content plus padding, ellipse: × √2)', () => {
    for (const shape of ['RECT', 'ROUNDED', 'UNDERLINE', 'NONE'] as const) {
      expect(shapeBox(shape, 41, 19, PADDING)).toMatchObject({ width: 61, height: 31 });
    }
    expect(shapeBox('ELLIPSE', 41, 19, PADDING)).toMatchObject({
      width: Math.ceil(41 * Math.SQRT2 + 20),
      height: Math.ceil(19 * Math.SQRT2 + 12),
    });
  });

  it('enlarges the new shapes beyond a rectangle', () => {
    const rect = shapeBox('RECT', 100, 20, PADDING);
    for (const shape of ['DIAMOND', 'HEXAGON', 'CAPSULE', 'PARALLELOGRAM', 'CLOUD'] as const) {
      expect(shapeBox(shape, 100, 20, PADDING).width, shape).toBeGreaterThan(rect.width);
    }
  });

  it('describes CLOUD with an SVG path and the other shapes without one', () => {
    const cloud = shapeOutline('CLOUD', 200, 80);
    expect(cloud.path).toMatch(/^M [\d.]+ [\d.]+ (Q [-\d. ]+)+Z$/);
    for (const shape of SHAPES.filter((s) => s !== 'CLOUD')) {
      expect(shapeOutline(shape, 200, 80).path).toBeNull();
    }
  });

  it('draws a parallelogram slanted to the right and a diamond through the edge midpoints', () => {
    expect(shapeOutline('PARALLELOGRAM', 100, 40).points).toEqual([10, 0, 100, 0, 90, 40, 0, 40]);
    expect(shapeOutline('DIAMOND', 100, 40).points).toEqual([50, 0, 100, 20, 50, 40, 0, 20]);
  });
});
