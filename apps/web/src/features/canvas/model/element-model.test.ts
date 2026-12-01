import { CanvasElementSchema, type EditableElementType } from '@board/contracts';
import { describe, expect, it } from 'vitest';

import { createElement, describeElement, normalizeBox } from './element-model';

const context = {
  boardId: '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d',
  userId: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  orderKey: 'a0',
  now: new Date('2026-12-01T10:00:00.000Z'),
};

const TYPES: EditableElementType[] = [
  'STICKY_NOTE',
  'TEXT',
  'RECTANGLE',
  'ELLIPSE',
  'DIAMOND',
  'TRIANGLE',
];

describe('createElement', () => {
  it.each(TYPES)('creates a %s that satisfies the shared contract', (type) => {
    const element = createElement(type, { x: -10, y: 20, width: 200, height: 200 }, context);
    expect(CanvasElementSchema.safeParse(element).success).toBe(true);
    expect(element.type).toBe(type);
  });

  it('enforces the type minimum size', () => {
    const note = createElement('STICKY_NOTE', { x: 0, y: 0, width: 5, height: 5 }, context);
    expect(note.width).toBe(40);
    expect(note.height).toBe(40);
  });
});

describe('normalizeBox', () => {
  it('replaces non-finite numbers, clamps coordinates and normalizes rotation', () => {
    expect(
      normalizeBox('RECTANGLE', {
        x: Number.NaN,
        y: 5e9,
        width: Number.POSITIVE_INFINITY,
        height: 10,
        rotation: -90,
      }),
    ).toEqual({ x: 0, y: 1_000_000, width: 4, height: 10, rotation: 270 });
  });
});

describe('describeElement', () => {
  it('includes the text when present', () => {
    const note = createElement('STICKY_NOTE', { x: 0, y: 0, width: 100, height: 100 }, context);
    if (note.type !== 'STICKY_NOTE') throw new Error('expected a sticky note');
    expect(describeElement(note)).toBe('Sticky note');
    expect(
      describeElement({ ...note, properties: { ...note.properties, text: '  Ship it ' } }),
    ).toBe('Sticky note: Ship it');
  });
});
