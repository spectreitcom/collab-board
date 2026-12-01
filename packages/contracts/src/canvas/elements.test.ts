import { describe, expect, it } from 'vitest';

import { CanvasElementSchema, type StickyNoteElement } from '../index.js';

const note: StickyNoteElement = {
  id: '6f1c7a3e-2b1d-4c5e-9f00-1a2b3c4d5e6f',
  boardId: '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d',
  type: 'STICKY_NOTE',
  x: -120.5,
  y: 40,
  width: 200,
  height: 200,
  rotation: 0,
  orderKey: 'a0',
  opacity: 1,
  locked: false,
  visible: true,
  parentId: null,
  properties: {
    text: 'Hello',
    backgroundColor: '#fde68a',
    textColor: '#1f2937',
    fontFamily: 'SANS',
    fontSize: 20,
    textAlign: 'center',
    verticalAlign: 'middle',
  },
  version: 1,
  createdBy: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  updatedBy: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  deletedAt: null,
};

const ok = (value: unknown) => CanvasElementSchema.safeParse(value).success;

describe('canvas element contracts', () => {
  it('accepts a valid sticky note', () => {
    expect(ok(note)).toBe(true);
  });

  it('requires finite coordinates within board-space limits (spec 10.13)', () => {
    expect(ok({ ...note, x: Number.POSITIVE_INFINITY })).toBe(false);
    expect(ok({ ...note, y: Number.NaN })).toBe(false);
    expect(ok({ ...note, x: 2_000_000 })).toBe(false);
  });

  it('keeps opacity between 0 and 1 and rotation in [0, 360)', () => {
    expect(ok({ ...note, opacity: 1.01 })).toBe(false);
    expect(ok({ ...note, opacity: 0 })).toBe(true);
    expect(ok({ ...note, rotation: 360 })).toBe(false);
  });

  it('validates properties according to the element type', () => {
    expect(ok({ ...note, type: 'RECTANGLE' })).toBe(false);
    expect(ok({ ...note, type: 'CONNECTOR' })).toBe(false);
    expect(ok({ ...note, properties: { ...note.properties, backgroundColor: 'yellow' } })).toBe(
      false,
    );
  });

  it('enforces type-specific minimum sizes', () => {
    expect(ok({ ...note, width: 20 })).toBe(false);
    const rectangle = {
      ...note,
      type: 'RECTANGLE',
      width: 10,
      height: 10,
      properties: {
        fillColor: 'transparent',
        strokeColor: '#111827',
        strokeWidth: 2,
        borderRadius: 0,
        borderStyle: 'solid',
        text: '',
        textColor: '#111827',
        fontSize: 16,
        textAlign: 'center',
      },
    };
    expect(ok(rectangle)).toBe(true);
  });

  it('rejects order keys with unexpected characters', () => {
    expect(ok({ ...note, orderKey: 'a 0' })).toBe(false);
    expect(ok({ ...note, orderKey: '' })).toBe(false);
  });
});
