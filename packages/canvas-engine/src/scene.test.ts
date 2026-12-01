import { describe, expect, it } from 'vitest';

import {
  cullRegion,
  cullTargets,
  rectContainsRect,
  visibleWorldRect,
  gridLines,
  gridSpacing,
  screenToWorld,
  zoomBy,
  zoomToFit,
  type HitTarget,
} from './index.js';

describe('gridSpacing', () => {
  it('keeps the on-screen spacing readable by doubling the world spacing when zoomed out', () => {
    expect(gridSpacing(1, 20)).toBe(20);
    expect(gridSpacing(0.5, 20)).toBe(20);
    expect(gridSpacing(0.25, 20)).toBe(40);
    expect(gridSpacing(0.1, 20)).toBe(160);
    expect(gridSpacing(4, 20)).toBe(20);
  });
});

describe('gridLines', () => {
  it('returns only the lines inside the visible world rectangle', () => {
    const lines = gridLines({ x: -25, y: 5, width: 50, height: 30 }, 20);
    expect(lines.vertical).toEqual([-20, 0, 20]);
    expect(lines.horizontal).toEqual([20]);
  });
});

describe('cullTargets', () => {
  const targets: HitTarget[] = [
    { id: 'in', box: { x: 0, y: 0, width: 10, height: 10, rotation: 0 } },
    { id: 'near', box: { x: 105, y: 0, width: 10, height: 10, rotation: 0 } },
    { id: 'far', box: { x: 1000, y: 0, width: 10, height: 10, rotation: 0 } },
  ];

  it('keeps targets intersecting the view plus a margin', () => {
    const view = { x: 0, y: 0, width: 100, height: 100 };
    expect(cullTargets(targets, view)).toEqual(['in']);
    expect(cullTargets(targets, view, 10)).toEqual(['in', 'near']);
  });
});

describe('zoomToFit', () => {
  it('centres the content and fits it inside the padded screen', () => {
    const screen = { width: 800, height: 600 };
    const viewport = zoomToFit({ x: 100, y: 100, width: 400, height: 100 }, screen, {
      padding: 50,
    });
    expect(viewport.zoom).toBe(1.75);
    const centre = screenToWorld({ x: 400, y: 300 }, viewport);
    expect(centre.x).toBeCloseTo(300);
    expect(centre.y).toBeCloseTo(150);
  });

  it('clamps to the zoom limits and handles empty content', () => {
    const screen = { width: 800, height: 600 };
    expect(zoomToFit({ x: 0, y: 0, width: 1, height: 1 }, screen).zoom).toBe(4);
    expect(zoomToFit({ x: 0, y: 0, width: 0, height: 0 }, screen).zoom).toBe(1);
  });
});

describe('zoomBy', () => {
  it('zooms around the screen centre', () => {
    const screen = { width: 800, height: 600 };
    const start = { x: 0, y: 0, zoom: 1 };
    const next = zoomBy(start, screen, 2);
    expect(next.zoom).toBe(2);
    const before = screenToWorld({ x: 400, y: 300 }, start);
    const after = screenToWorld({ x: 400, y: 300 }, next);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });
});

describe('cullRegion', () => {
  const screen = { width: 800, height: 600 };

  it('covers the visible area plus overscan', () => {
    const viewport = { x: -130, y: 70, zoom: 1.3 };
    const region = cullRegion(viewport, screen);
    const view = visibleWorldRect(viewport, screen);
    expect(rectContainsRect(region, view)).toBe(true);
  });

  it('stays the same for small pans, so culling does not re-run on every pointer move', () => {
    const a = cullRegion({ x: 0, y: 0, zoom: 1 }, screen);
    expect(cullRegion({ x: -20, y: 15, zoom: 1 }, screen)).toEqual(a);
    expect(cullRegion({ x: -2000, y: 0, zoom: 1 }, screen)).not.toEqual(a);
  });
});
