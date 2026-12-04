import { describe, expect, it } from 'vitest';

import { hitTestBox, idsInRect, topmostHit, type HitTarget } from './index.js';

const square = { x: 0, y: 0, width: 100, height: 100, rotation: 0 };

describe('hitTestBox', () => {
  it('hits rectangles inclusively and respects rotation', () => {
    expect(hitTestBox({ x: 100, y: 100 }, square)).toBe(true);
    expect(hitTestBox({ x: 101, y: 50 }, square)).toBe(false);
    const rotated = { ...square, rotation: 45 };
    // The rotated square's top-right corner swings to (70.7, 70.7); (90, 10) is now outside.
    expect(hitTestBox({ x: 90, y: 10 }, rotated)).toBe(false);
    expect(hitTestBox({ x: 0, y: 100 }, rotated)).toBe(true);
  });

  it('uses the inscribed ellipse for ellipses', () => {
    expect(hitTestBox({ x: 50, y: 50 }, square, 'ellipse')).toBe(true);
    expect(hitTestBox({ x: 5, y: 5 }, square, 'ellipse')).toBe(false);
    expect(hitTestBox({ x: 50, y: 0 }, square, 'ellipse')).toBe(true);
  });

  it('uses the inscribed diamond for diamonds', () => {
    expect(hitTestBox({ x: 50, y: 5 }, square, 'diamond')).toBe(true);
    expect(hitTestBox({ x: 10, y: 10 }, square, 'diamond')).toBe(false);
  });

  it('uses a stadium for terminators', () => {
    const box = { x: 0, y: 0, width: 160, height: 120, rotation: 0 };
    expect(hitTestBox({ x: 2, y: 2 }, box, 'terminator')).toBe(false);
    expect(hitTestBox({ x: 80, y: 2 }, box, 'terminator')).toBe(true);
    expect(hitTestBox({ x: 2, y: 60 }, box, 'terminator')).toBe(true);
    const tall = { x: 0, y: 0, width: 60, height: 160, rotation: 0 };
    expect(hitTestBox({ x: 2, y: 2 }, tall, 'terminator')).toBe(false);
    expect(hitTestBox({ x: 30, y: 2 }, tall, 'terminator')).toBe(true);
    expect(hitTestBox({ x: 2, y: 80 }, tall, 'terminator')).toBe(true);
  });

  it('uses the slanted outline for parallelograms', () => {
    const box = { x: 0, y: 0, width: 160, height: 120, rotation: 0 };
    expect(hitTestBox({ x: 2, y: 2 }, box, 'parallelogram')).toBe(false);
    expect(hitTestBox({ x: 158, y: 118 }, box, 'parallelogram')).toBe(false);
    expect(hitTestBox({ x: 80, y: 60 }, box, 'parallelogram')).toBe(true);
  });

  it('uses the hexagon outline for preparation symbols', () => {
    const box = { x: 0, y: 0, width: 160, height: 120, rotation: 0 };
    expect(hitTestBox({ x: 2, y: 2 }, box, 'preparation')).toBe(false);
    expect(hitTestBox({ x: 2, y: 60 }, box, 'preparation')).toBe(true);
    expect(hitTestBox({ x: 80, y: 60 }, box, 'preparation')).toBe(true);
  });

  it('uses an isosceles triangle with its apex at the top centre', () => {
    expect(hitTestBox({ x: 50, y: 2 }, square, 'triangle')).toBe(true);
    expect(hitTestBox({ x: 10, y: 10 }, square, 'triangle')).toBe(false);
    expect(hitTestBox({ x: 1, y: 99 }, square, 'triangle')).toBe(true);
  });

  it('accepts a tolerance around the shape', () => {
    expect(hitTestBox({ x: 103, y: 50 }, square, 'rect', 5)).toBe(true);
  });
});

describe('topmostHit', () => {
  const targets: HitTarget[] = [
    { id: 'bottom', box: square },
    { id: 'top', box: { x: 50, y: 50, width: 100, height: 100, rotation: 0 } },
    {
      id: 'ellipse',
      box: { x: 200, y: 0, width: 100, height: 100, rotation: 0 },
      shape: 'ellipse',
    },
  ];

  it('returns the last (top-most) target under the point', () => {
    expect(topmostHit({ x: 75, y: 75 }, targets)).toBe('top');
    expect(topmostHit({ x: 10, y: 10 }, targets)).toBe('bottom');
    expect(topmostHit({ x: 205, y: 5 }, targets)).toBeNull();
  });
});

describe('idsInRect', () => {
  const targets: HitTarget[] = [
    { id: 'a', box: { x: 0, y: 0, width: 10, height: 10, rotation: 0 } },
    { id: 'b', box: { x: 20, y: 0, width: 10, height: 10, rotation: 0 } },
    // Rotated 45° around its corner: its bounding box reaches into negative x.
    { id: 'c', box: { x: 50, y: 0, width: 10, height: 10, rotation: 45 } },
  ];

  it('selects targets whose bounds intersect the marquee', () => {
    expect(idsInRect({ x: 5, y: 5, width: 20, height: 2 }, targets)).toEqual(['a', 'b']);
  });

  it('can require full containment', () => {
    expect(idsInRect({ x: -1, y: -1, width: 25, height: 12 }, targets, 'contain')).toEqual(['a']);
  });

  it('uses rotated bounds', () => {
    expect(idsInRect({ x: 43, y: 5, width: 2, height: 2 }, targets)).toEqual(['c']);
  });
});
