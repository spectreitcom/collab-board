import { describe, expect, it } from 'vitest';

import { entityHeight, entityLayout, entityRowAt, entityRowRect } from './index.js';

const box = { x: 100, y: 50, width: 240, height: 114.8 };

describe('entityLayout', () => {
  it('derives metrics from the font size', () => {
    const layout = entityLayout(14);
    expect(layout.headerHeight).toBeCloseTo(30.8);
    expect(layout.rowHeight).toBeCloseTo(28);
    expect(layout.padding).toBe(10);
    expect(layout.markerWidth).toBeCloseTo(22.4);
  });

  it('computes the height with at least one row', () => {
    expect(entityHeight(14, 3)).toBeCloseTo(114.8);
    expect(entityHeight(14, 0)).toBeCloseTo(58.8);
  });
});

describe('entityRowRect', () => {
  it('returns the world rectangle of a row', () => {
    const rect = entityRowRect(box, 14, 1);
    expect(rect.x).toBe(100);
    expect(rect.y).toBeCloseTo(108.8);
    expect(rect.width).toBe(240);
    expect(rect.height).toBeCloseTo(28);
  });
});

describe('entityRowAt', () => {
  it('finds the header, a row, or nothing', () => {
    expect(entityRowAt(box, 14, 3, { x: 150, y: 60 })).toBe('header');
    expect(entityRowAt(box, 14, 3, { x: 150, y: 110 })).toBe(1);
    expect(entityRowAt(box, 14, 3, { x: 150, y: 200 })).toBeNull();
    expect(entityRowAt(box, 14, 3, { x: 50, y: 110 })).toBeNull();
  });

  it('has no row to hit without columns', () => {
    expect(entityRowAt({ ...box, height: 58.8 }, 14, 0, { x: 150, y: 90 })).toBeNull();
  });
});
