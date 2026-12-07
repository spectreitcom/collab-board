import type { HitShape } from '../dist/index.js';

const SHAPES: HitShape[] = [
  'rect',
  'ellipse',
  'diamond',
  'triangle',
  'terminator',
  'parallelogram',
];

export const SCREEN = { width: 1920, height: 1080 };

/** Deterministic PRNG (mulberry32) so every run measures the same board. */
export function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** An element as the store holds it: a plain record the layer maps to a box on every check. */
export interface StoredElement {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  shape: HitShape;
}

/** A board of `n` elements spread over ~ 300 × 300 world units per element; 20 % rotated. */
export function board(n: number): StoredElement[] {
  const rnd = random(n);
  const side = Math.sqrt(n) * 300;
  return Array.from({ length: n }, (_, i) => ({
    id: `el-${i.toString(36).padStart(6, '0')}`,
    x: rnd() * side - side / 2,
    y: rnd() * side - side / 2,
    width: 40 + rnd() * 200,
    height: 30 + rnd() * 150,
    rotation: rnd() < 0.2 ? rnd() * 360 : 0,
    shape: SHAPES[i % SHAPES.length]!,
  }));
}
