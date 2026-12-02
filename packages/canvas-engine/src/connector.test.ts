import { describe, expect, it } from 'vitest';

import {
  anchorPoint,
  connectorBounds,
  connectorRoute,
  resolveConnector,
  routeBounds,
  type Box,
} from './index.js';

const left: Box = { x: 0, y: 0, width: 100, height: 50, rotation: 0 };
const right: Box = { x: 300, y: 0, width: 100, height: 50, rotation: 0 };
const below: Box = { x: 0, y: 300, width: 100, height: 50, rotation: 0 };

describe('anchorPoint', () => {
  it('returns side midpoints, honouring rotation', () => {
    expect(anchorPoint(left, 'right')).toEqual({ x: 100, y: 25 });
    expect(anchorPoint(left, 'top')).toEqual({ x: 50, y: 0 });
    const rotated = anchorPoint({ ...left, rotation: 90 }, 'right');
    expect(rotated.x).toBeCloseTo(-25);
    expect(rotated.y).toBeCloseTo(100);
  });
});

describe('resolveConnector', () => {
  it('picks the facing sides automatically', () => {
    expect(
      resolveConnector(
        { box: left, anchor: 'auto', point: { x: 0, y: 0 } },
        { box: right, anchor: 'auto', point: { x: 0, y: 0 } },
      ),
    ).toMatchObject({ start: { x: 100, y: 25 }, end: { x: 300, y: 25 } });
    expect(
      resolveConnector(
        { box: left, anchor: 'auto', point: { x: 0, y: 0 } },
        { box: below, anchor: 'auto', point: { x: 0, y: 0 } },
      ),
    ).toMatchObject({ start: { x: 50, y: 50 }, end: { x: 50, y: 300 } });
  });

  it('uses explicit anchors and free points', () => {
    expect(
      resolveConnector(
        { box: left, anchor: 'bottom', point: { x: 0, y: 0 } },
        { box: null, anchor: 'auto', point: { x: 500, y: 500 } },
      ),
    ).toMatchObject({ start: { x: 50, y: 50 }, end: { x: 500, y: 500 } });
  });
});

describe('connectorBounds', () => {
  it('spans both ends and is never thinner than one unit', () => {
    expect(connectorBounds({ x: 10, y: 5 }, { x: -10, y: 5 })).toEqual({
      x: -10,
      y: 5,
      width: 20,
      height: 1,
    });
  });
});

describe('connectorRoute', () => {
  const resolve = (a: Box, b: Box) =>
    resolveConnector(
      { box: a, anchor: 'auto', point: { x: 0, y: 0 } },
      { box: b, anchor: 'auto', point: { x: 0, y: 0 } },
    );

  it('reports the outward direction of attached sides', () => {
    const resolved = resolve(left, right);
    expect(resolved.startDirection).toEqual({ x: 1, y: 0 });
    expect(resolved.endDirection).toEqual({ x: -1, y: 0 });
  });

  it('routes straight, orthogonal (with elbows) and curved connectors', () => {
    const resolved = resolve(left, { ...right, y: 200 });
    expect(connectorRoute(resolved, 'straight')).toEqual({
      points: [100, 25, 300, 225],
      bezier: false,
    });
    const orthogonal = connectorRoute(resolved, 'orthogonal');
    expect(orthogonal.bezier).toBe(false);
    expect(orthogonal.points).toEqual([100, 25, 200, 25, 200, 225, 300, 225]);
    // Every segment is horizontal or vertical.
    for (let i = 0; i + 3 < orthogonal.points.length; i += 2) {
      const [x1, y1, x2, y2] = orthogonal.points.slice(i, i + 4);
      expect(x1 === x2 || y1 === y2).toBe(true);
    }
    const curved = connectorRoute(resolved, 'curved');
    expect(curved.bezier).toBe(true);
    expect(curved.points).toHaveLength(8);
    expect(curved.points[2]).toBeGreaterThan(100); // leaves to the right
  });

  it('turns once between a horizontal and a vertical side', () => {
    const route = connectorRoute(
      {
        start: { x: 0, y: 0 },
        end: { x: 200, y: 200 },
        startDirection: { x: 1, y: 0 },
        endDirection: { x: 0, y: -1 },
      },
      'orthogonal',
    );
    expect(route.points).toEqual([0, 0, 200, 0, 200, 200]);
  });

  it('bounds include every route point', () => {
    expect(routeBounds([0, 0, 50, -20, 100, 10])).toEqual({ x: 0, y: -20, width: 100, height: 30 });
    expect(routeBounds([5, 5, 5, 5])).toEqual({ x: 5, y: 5, width: 1, height: 1 });
  });
});
