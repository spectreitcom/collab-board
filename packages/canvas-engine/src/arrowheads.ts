import type { Point } from './types.js';

/** Connector line ends (mirrors `ArrowheadSchema` in `@board/contracts`). */
export type ArrowheadKind =
  | 'none'
  | 'arrow'
  | 'open-arrow'
  | 'circle'
  | 'triangle'
  | 'diamond'
  | 'diamond-filled'
  | 'er-one'
  | 'er-only-one'
  | 'er-zero-or-one'
  | 'er-many'
  | 'er-one-or-many'
  | 'er-zero-or-many';

/** `stroke`: filled with the line colour; `background`: filled with the board colour (hides the line below). */
export type HeadFill = 'stroke' | 'background' | 'none';

/** Drawing primitives of a head; every primitive is outlined with the connector stroke. */
export type HeadPrimitive =
  | { kind: 'path'; points: Point[]; closed: boolean; fill: HeadFill }
  | { kind: 'circle'; center: Point; radius: number; fill: HeadFill };

export interface ArrowheadGeometry {
  primitives: HeadPrimitive[];
  /** Length to cut from the line at this end so it stops at the head's base. */
  inset: number;
}

export function arrowheadSize(strokeWidth: number): number {
  return 6 + strokeWidth * 2;
}

/**
 * Head shapes at `tip`; `direction` is the unit vector pointing out of the line (towards the tip).
 * UML: triangle (generalization), diamonds (aggregation / composition). ER: bars, circles and crow's feet.
 */
export function arrowheadGeometry(
  kind: ArrowheadKind,
  tip: Point,
  direction: Point,
  strokeWidth: number,
): ArrowheadGeometry {
  const s = arrowheadSize(strokeWidth);
  const normal = { x: -direction.y, y: direction.x };
  const back = (d: number): Point => ({ x: tip.x - direction.x * d, y: tip.y - direction.y * d });
  const side = (p: Point, w: number): Point => ({ x: p.x + normal.x * w, y: p.y + normal.y * w });
  const bar = (d: number): HeadPrimitive => ({
    kind: 'path',
    points: [side(back(d), s / 2), side(back(d), -s / 2)],
    closed: false,
    fill: 'none',
  });
  const circle = (d: number, radius: number): HeadPrimitive => ({
    kind: 'circle',
    center: back(d),
    radius,
    fill: 'background',
  });
  const crowsFoot = (): HeadPrimitive[] =>
    [side(tip, s / 2), tip, side(tip, -s / 2)].map((end) => ({
      kind: 'path',
      points: [back(s), end],
      closed: false,
      fill: 'none',
    }));
  const triangle = (fill: HeadFill): HeadPrimitive => ({
    kind: 'path',
    points: [tip, side(back(s), s / 2), side(back(s), -s / 2)],
    closed: true,
    fill,
  });
  const diamond = (fill: HeadFill): HeadPrimitive => ({
    kind: 'path',
    points: [tip, side(back(0.8 * s), s / 2), back(1.6 * s), side(back(0.8 * s), -s / 2)],
    closed: true,
    fill,
  });

  switch (kind) {
    case 'none':
      return { primitives: [], inset: 0 };
    case 'arrow':
      return { primitives: [triangle('stroke')], inset: s };
    case 'open-arrow':
      return {
        primitives: [
          {
            kind: 'path',
            points: [side(back(s), s / 2), tip, side(back(s), -s / 2)],
            closed: false,
            fill: 'none',
          },
        ],
        inset: 0,
      };
    case 'triangle':
      return { primitives: [triangle('background')], inset: s };
    case 'diamond':
      return { primitives: [diamond('background')], inset: 1.6 * s };
    case 'diamond-filled':
      return { primitives: [diamond('stroke')], inset: 1.6 * s };
    case 'circle':
      return { primitives: [circle(s / 2, s / 2)], inset: s };
    case 'er-one':
      return { primitives: [bar(0.6 * s)], inset: 0 };
    case 'er-only-one':
      return { primitives: [bar(0.6 * s), bar(s)], inset: 0 };
    case 'er-zero-or-one':
      return { primitives: [bar(0.6 * s), circle(1.5 * s, 0.35 * s)], inset: 0 };
    case 'er-many':
      return { primitives: crowsFoot(), inset: 0 };
    case 'er-one-or-many':
      return { primitives: [...crowsFoot(), bar(1.4 * s)], inset: 0 };
    case 'er-zero-or-many':
      return { primitives: [...crowsFoot(), circle(1.6 * s, 0.35 * s)], inset: 0 };
  }
}
