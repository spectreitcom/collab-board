import { describe, expect, it } from 'vitest';

import { arrowheadGeometry, type HeadPrimitive } from './arrowheads.js';
import type { Point } from './types.js';

const tip: Point = { x: 100, y: 0 };
const right: Point = { x: 1, y: 0 };
const head = (kind: Parameters<typeof arrowheadGeometry>[0]) =>
  arrowheadGeometry(kind, tip, right, 2);

const sorted = (points: Point[]) =>
  points
    .map((q) => ({ x: Math.round(q.x * 1e6) / 1e6 + 0, y: Math.round(q.y * 1e6) / 1e6 + 0 }))
    .sort((a, b) => a.x - b.x || a.y - b.y);
const paths = (primitives: HeadPrimitive[]) =>
  primitives.filter((q): q is Extract<HeadPrimitive, { kind: 'path' }> => q.kind === 'path');
const circles = (primitives: HeadPrimitive[]) =>
  primitives.filter((q): q is Extract<HeadPrimitive, { kind: 'circle' }> => q.kind === 'circle');

describe('arrowheadGeometry', () => {
  it('none has no primitives and no inset', () => {
    expect(head('none')).toEqual({ primitives: [], inset: 0 });
  });

  it('arrow is a filled triangle', () => {
    const { primitives, inset } = head('arrow');
    expect(primitives).toHaveLength(1);
    const [triangle] = paths(primitives);
    expect(triangle).toMatchObject({ closed: true, fill: 'stroke' });
    expect(sorted(triangle!.points)).toEqual(sorted([tip, { x: 90, y: 5 }, { x: 90, y: -5 }]));
    expect(inset).toBe(10);
  });

  it('open-arrow is two wings without inset', () => {
    const { primitives, inset } = head('open-arrow');
    expect(paths(primitives)[0]).toMatchObject({ closed: false, fill: 'none' });
    expect(inset).toBe(0);
  });

  it('triangle is hollow; diamonds reach 1.6 sizes back', () => {
    expect(paths(head('triangle').primitives)[0]?.fill).toBe('background');
    const diamond = head('diamond');
    expect(diamond.inset).toBe(16);
    expect(paths(diamond.primitives)[0]).toMatchObject({ closed: true, fill: 'background' });
    expect(sorted(paths(diamond.primitives)[0]!.points)[0]).toEqual({ x: 84, y: 0 });
    expect(paths(head('diamond-filled').primitives)[0]?.fill).toBe('stroke');
  });

  it('circle sits behind the tip', () => {
    const { primitives, inset } = head('circle');
    expect(circles(primitives)[0]).toMatchObject({ center: { x: 95, y: 0 }, radius: 5 });
    expect(inset).toBe(10);
  });

  it("er-many draws a crow's foot", () => {
    const { primitives, inset } = head('er-many');
    const foot = paths(primitives);
    expect(foot).toHaveLength(3);
    for (const path of foot) expect(path.points[0]).toEqual({ x: 90, y: 0 });
    expect(sorted(foot.map((path) => path.points[1]!))).toEqual(
      sorted([
        { x: 100, y: 5 },
        { x: 100, y: 0 },
        { x: 100, y: -5 },
      ]),
    );
    expect(inset).toBe(0);
  });

  it('er bars and circles', () => {
    const bars = (kind: Parameters<typeof head>[0]) =>
      paths(head(kind).primitives).map((path) => sorted(path.points));
    expect(bars('er-one')).toEqual([
      [
        { x: 94, y: -5 },
        { x: 94, y: 5 },
      ],
    ]);
    expect(
      bars('er-only-one')
        .map((bar) => bar[0]!.x)
        .sort(),
    ).toEqual([90, 94]);
    const zeroOrOne = head('er-zero-or-one').primitives;
    expect(circles(zeroOrOne)[0]).toMatchObject({ center: { x: 85, y: 0 }, fill: 'background' });
    expect(circles(zeroOrOne)[0]!.radius).toBeCloseTo(3.5);
    expect(paths(head('er-one-or-many').primitives)).toHaveLength(4);
    const zeroOrMany = head('er-zero-or-many').primitives;
    expect(paths(zeroOrMany)).toHaveLength(3);
    expect(circles(zeroOrMany)[0]!.center).toEqual({ x: 84, y: 0 });
  });

  it('rotates with direction', () => {
    const { primitives } = arrowheadGeometry('arrow', { x: 0, y: 100 }, { x: 0, y: 1 }, 2);
    expect(sorted(paths(primitives)[0]!.points)).toEqual(
      sorted([
        { x: 0, y: 100 },
        { x: -5, y: 90 },
        { x: 5, y: 90 },
      ]),
    );
  });
});
