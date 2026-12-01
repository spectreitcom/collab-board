import { describe, expect, it } from 'vitest';

import {
  clampZoom,
  panBy,
  screenToWorld,
  visibleWorldRect,
  worldToScreen,
  zoomAt,
  type Viewport,
} from './index.js';

const viewport: Viewport = { x: 100, y: -50, zoom: 2 };

describe('coordinate transforms', () => {
  it('maps world to screen using screen = world * zoom + viewport', () => {
    expect(worldToScreen({ x: 10, y: 20 }, viewport)).toEqual({ x: 120, y: -10 });
  });

  it('maps screen to world as the inverse', () => {
    expect(screenToWorld({ x: 120, y: -10 }, viewport)).toEqual({ x: 10, y: 20 });
  });

  it('round-trips negative world coordinates', () => {
    const world = { x: -1234.5, y: -0.25 };
    const back = screenToWorld(worldToScreen(world, viewport), viewport);
    expect(back.x).toBeCloseTo(world.x);
    expect(back.y).toBeCloseTo(world.y);
  });
});

describe('clampZoom', () => {
  it('respects configurable limits', () => {
    expect(clampZoom(10)).toBe(4);
    expect(clampZoom(0.01)).toBe(0.1);
    expect(clampZoom(10, { min: 0.5, max: 8 })).toBe(8);
  });
});

describe('panBy', () => {
  it('moves the viewport by a screen delta without changing zoom', () => {
    expect(panBy(viewport, { x: 5, y: 5 })).toEqual({ x: 105, y: -45, zoom: 2 });
  });
});

describe('zoomAt', () => {
  it('keeps the world point under the cursor fixed', () => {
    const cursor = { x: 400, y: 300 };
    const before = screenToWorld(cursor, viewport);
    const next = zoomAt(viewport, cursor, 3);
    const after = screenToWorld(cursor, next);
    expect(next.zoom).toBe(3);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it('clamps the requested zoom', () => {
    expect(zoomAt(viewport, { x: 0, y: 0 }, 100).zoom).toBe(4);
  });
});

describe('visibleWorldRect', () => {
  it('returns the world area covered by the screen', () => {
    expect(visibleWorldRect(viewport, { width: 800, height: 600 })).toEqual({
      x: -50,
      y: 25,
      width: 400,
      height: 300,
    });
  });
});
