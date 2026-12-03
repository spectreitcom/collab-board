import type { TopicShape } from '@board/mindmap-engine';

/**
 * Topic box geometry per shape (spec "Topic style"): how much larger than its content a box is, so the content
 * rectangle lies inside the outline, and the outline itself. Connectors attach to the box, not to the outline.
 */

export interface ShapeBox {
  /** Whole-pixel box size. */
  readonly width: number;
  readonly height: number;
  /** Top-left corner of the content rectangle inside the box (the content is centred). */
  readonly contentX: number;
  readonly contentY: number;
}

export interface ShapeOutline {
  /**
   * A closed polygon `[x0, y0, x1, y1, …]` in box coordinates: the exact outline of polygonal shapes, sampled for
   * `ELLIPSE` and `CAPSULE`, the bump valleys (a polygon inside the outline) for `CLOUD`. `RECT`, `ROUNDED`,
   * `UNDERLINE` and `NONE` give the box rectangle.
   */
  readonly points: readonly number[];
  /** SVG path data of the outline for `CLOUD` (quadratic bumps); null for the other shapes. */
  readonly path: string | null;
}

const NO_PADDING = { x: 0, y: 0 } as const;

/** `HEXAGON`: the side points stick out by a third of the height. */
const HEXAGON_INSET = 1 / 3;
/** `PARALLELOGRAM`: horizontal slant as a share of the height. */
const PARALLELOGRAM_SLANT = 1 / 4;
/** `CLOUD`: bump depth as a share of the height, and the fewest bumps (used for sizing). */
const CLOUD_DEPTH = 0.1;
const CLOUD_MIN_BUMPS = 8;
/** Vertices of a sampled ellipse. */
const ELLIPSE_SEGMENTS = 48;

const centred = (width: number, height: number, cw: number, ch: number): ShapeBox => ({
  width,
  height,
  contentX: (width - cw) / 2,
  contentY: (height - ch) / 2,
});

/**
 * Box of a topic whose content (image, title row, labels) is `contentWidth` × `contentHeight`, with `padding`
 * between the content and the outline. Rectangular shapes: content plus padding; `ELLIPSE`: the content × √2 plus
 * padding (as before MM2b); the other shapes add the room their slanted or curved sides take.
 */
export function shapeBox(
  shape: TopicShape,
  contentWidth: number,
  contentHeight: number,
  padding: { readonly x: number; readonly y: number } = NO_PADDING,
): ShapeBox {
  const cw = contentWidth;
  const ch = contentHeight;
  switch (shape) {
    case 'RECT':
    case 'ROUNDED':
    case 'UNDERLINE':
    case 'NONE':
      return centred(Math.ceil(cw + padding.x * 2), Math.ceil(ch + padding.y * 2), cw, ch);
    case 'ELLIPSE':
      // An ellipse through the corners of the content box has semi-axes √2 times larger.
      return centred(
        Math.ceil(cw * Math.SQRT2 + padding.x * 2),
        Math.ceil(ch * Math.SQRT2 + padding.y * 2),
        cw,
        ch,
      );
    case 'DIAMOND':
      // The smallest diamond around a rectangle has twice its size.
      return centred(Math.ceil(cw * 2 + padding.x * 2), Math.ceil(ch * 2 + padding.y * 2), cw, ch);
    case 'HEXAGON': {
      // The padding is kept from the slanted side at the height of the content's corners.
      const height = Math.ceil(ch + padding.y * 2);
      const inset = height * HEXAGON_INSET;
      return centred(Math.ceil(cw + 2 * (padding.x + (inset * ch) / height)), height, cw, ch);
    }
    case 'PARALLELOGRAM': {
      const height = Math.ceil(ch + padding.y * 2);
      const slant = height * PARALLELOGRAM_SLANT;
      // The slanted side at the content's top (left) / bottom (right) edge.
      const side = (slant * (height + ch)) / (2 * height);
      return centred(Math.ceil(cw + 2 * (padding.x + side)), height, cw, ch);
    }
    case 'CAPSULE': {
      const height = Math.ceil(ch + padding.y * 2);
      const r = height / 2;
      // The round end at the height of the content's corners.
      const end = r - Math.sqrt(Math.max(0, r * r - (ch / 2) ** 2));
      return centred(Math.ceil(cw + 2 * (padding.x + end)), height, cw, ch);
    }
    case 'CLOUD': {
      // Bump valleys lie on an inner ellipse, a polygon of ≥ 8 vertices inscribed in it holds the content.
      const fit = Math.SQRT2 / Math.cos(Math.PI / CLOUD_MIN_BUMPS);
      const a = (cw / 2) * fit + padding.x;
      const b = (ch / 2) * fit + padding.y;
      const height = Math.ceil((2 * b) / (1 - 2 * CLOUD_DEPTH));
      const width = Math.ceil(2 * a + 2 * CLOUD_DEPTH * height);
      return centred(width, height, cw, ch);
    }
  }
}

const rectangle = (w: number, h: number): number[] => [0, 0, w, 0, w, h, 0, h];

function ellipsePoints(cx: number, cy: number, a: number, b: number, n: number): number[] {
  const points: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = (2 * Math.PI * i) / n;
    points.push(cx + a * Math.cos(t), cy + b * Math.sin(t));
  }
  return points;
}

/** A capsule: two half circles of radius `height / 2` joined by straight sides. */
function capsulePoints(w: number, h: number): number[] {
  const r = Math.min(h, w) / 2;
  const points: number[] = [];
  const steps = 16;
  // Right end from the top to the bottom, then the left end from the bottom to the top.
  for (let i = 0; i <= steps; i++) {
    const t = -Math.PI / 2 + (Math.PI * i) / steps;
    points.push(w - r + r * Math.cos(t), h / 2 + r * Math.sin(t));
  }
  for (let i = 0; i <= steps; i++) {
    const t = Math.PI / 2 + (Math.PI * i) / steps;
    points.push(r + r * Math.cos(t), h / 2 + r * Math.sin(t));
  }
  return points;
}

const round = (value: number): number => Math.round(value * 100) / 100;

/** Cloud: bumps between valleys on an inner ellipse, about half the height apart (at least 8). */
function cloud(w: number, h: number): ShapeOutline {
  const depth = CLOUD_DEPTH * h;
  const a = w / 2 - depth;
  const b = h / 2 - depth;
  // Ramanujan's approximation of the inner ellipse's perimeter.
  const perimeter = Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
  const bumps = Math.max(CLOUD_MIN_BUMPS, Math.round(perimeter / (h * 0.5)));
  const valleys = ellipsePoints(w / 2, h / 2, a, b, bumps);
  let path = `M ${round(valleys[0]!)} ${round(valleys[1]!)}`;
  for (let i = 0; i < bumps; i++) {
    const x0 = valleys[2 * i]!;
    const y0 = valleys[2 * i + 1]!;
    const x1 = valleys[(2 * (i + 1)) % valleys.length]!;
    const y1 = valleys[(2 * (i + 1) + 1) % valleys.length]!;
    // The control point lies twice the depth out along the chord's outer normal: the curve bulges by the depth at
    // most, so it stays inside the box.
    const mx = (x0 + x1) / 2;
    const my = (y0 + y1) / 2;
    const length = Math.hypot(x1 - x0, y1 - y0) || 1;
    let nx = (y1 - y0) / length;
    let ny = (x0 - x1) / length;
    if (nx * (mx - w / 2) + ny * (my - h / 2) < 0) {
      nx = -nx;
      ny = -ny;
    }
    const cx = mx + 2 * depth * nx;
    const cy = my + 2 * depth * ny;
    path += ` Q ${round(cx)} ${round(cy)} ${round(x1)} ${round(y1)}`;
  }
  return { points: valleys, path: `${path} Z` };
}

/** Outline of a `width` × `height` box of `shape` (see `ShapeOutline`). */
export function shapeOutline(shape: TopicShape, width: number, height: number): ShapeOutline {
  const w = width;
  const h = height;
  switch (shape) {
    case 'RECT':
    case 'ROUNDED':
    case 'UNDERLINE':
    case 'NONE':
      return { points: rectangle(w, h), path: null };
    case 'ELLIPSE':
      return { points: ellipsePoints(w / 2, h / 2, w / 2, h / 2, ELLIPSE_SEGMENTS), path: null };
    case 'DIAMOND':
      return { points: [w / 2, 0, w, h / 2, w / 2, h, 0, h / 2], path: null };
    case 'HEXAGON': {
      const inset = Math.min(h * HEXAGON_INSET, w / 2);
      return {
        points: [inset, 0, w - inset, 0, w, h / 2, w - inset, h, inset, h, 0, h / 2],
        path: null,
      };
    }
    case 'PARALLELOGRAM': {
      const slant = Math.min(h * PARALLELOGRAM_SLANT, w / 2);
      return { points: [slant, 0, w, 0, w - slant, h, 0, h], path: null };
    }
    case 'CAPSULE':
      return { points: capsulePoints(w, h), path: null };
    case 'CLOUD':
      return cloud(w, h);
  }
}
