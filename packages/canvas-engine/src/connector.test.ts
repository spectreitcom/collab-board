import { describe, expect, it } from 'vitest';

import {
  anchorPoint,
  connectorBounds,
  connectorRoute,
  isSelfLoop,
  resolveConnector,
  routeBounds,
  selfLoopRoute,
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

describe('entity row anchors', () => {
  const entity: Box = { x: 100, y: 50, width: 240, height: 114.8, rotation: 0 };
  const row = { top: 30.8, height: 28 };

  it('anchors a row end on the facing edge at the row centre', () => {
    const toRight = resolveConnector(
      { box: entity, anchor: 'auto', point: { x: 0, y: 0 }, row },
      { box: { ...right, x: 600 }, anchor: 'auto', point: { x: 0, y: 0 } },
    );
    expect(toRight.start.x).toBeCloseTo(340);
    expect(toRight.start.y).toBeCloseTo(94.8);
    expect(toRight.startDirection).toEqual({ x: 1, y: 0 });
    const toLeft = resolveConnector(
      { box: entity, anchor: 'auto', point: { x: 0, y: 0 }, row },
      { box: { ...right, x: -400 }, anchor: 'auto', point: { x: 0, y: 0 } },
    );
    expect(toLeft.start.x).toBeCloseTo(100);
    expect(toLeft.start.y).toBeCloseTo(94.8);
    expect(toLeft.startDirection).toEqual({ x: -1, y: 0 });
  });

  it('draws a self-loop out of the right side', () => {
    const source = { box: entity, anchor: 'auto' as const, point: { x: 0, y: 0 }, row };
    const target = {
      box: { ...entity },
      anchor: 'auto' as const,
      point: { x: 0, y: 0 },
      row: { top: 86.8, height: 28 },
    };
    expect(isSelfLoop(source, target)).toBe(true);
    expect(isSelfLoop(source, { ...target, row: undefined })).toBe(false);
    expect(isSelfLoop(source, { ...target, box: { ...entity, x: 101 } })).toBe(false);
    const resolved = resolveConnector(source, target);
    expect(resolved.start.x).toBeCloseTo(340);
    expect(resolved.end.x).toBeCloseTo(340);
    const points = selfLoopRoute(resolved);
    expect(points.bezier).toBe(false);
    const expected = [340, 94.8, 364, 94.8, 364, 150.8, 340, 150.8];
    expected.forEach((value, i) => expect(points.points[i]).toBeCloseTo(value));
    expect(points.points).toHaveLength(8);
  });
});
