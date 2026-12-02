import { describe, expect, it } from 'vitest';

import {
  BoardOperationRequestSchema,
  ElementOperationSchema,
  MAX_OPERATIONS_PER_BATCH,
} from '../index.js';

const ID = '6f1c7a3e-2b1d-4c5e-9f00-1a2b3c4d5e6f';
const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';

const draft = {
  id: ID,
  type: 'RECTANGLE',
  x: 0,
  y: 0,
  width: 100,
  height: 80,
  rotation: 0,
  orderKey: 'a0',
  opacity: 1,
  locked: false,
  visible: true,
  parentId: null,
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

const ok = (value: unknown) => ElementOperationSchema.safeParse(value).success;

describe('canvas operation contracts', () => {
  it('accepts a create operation whose element id matches', () => {
    expect(ok({ type: 'CREATE_ELEMENT', elementId: ID, payload: { element: draft } })).toBe(true);
    expect(
      ok({
        type: 'CREATE_ELEMENT',
        elementId: BOARD,
        payload: { element: draft },
      }),
    ).toBe(false);
  });

  it('rejects server-assigned fields in a new element', () => {
    expect(
      ok({
        type: 'CREATE_ELEMENT',
        elementId: ID,
        payload: { element: { ...draft, createdBy: BOARD } },
      }),
    ).toBe(true); // stripped by `omit`, never trusted
    const parsed = ElementOperationSchema.parse({
      type: 'CREATE_ELEMENT',
      elementId: ID,
      payload: { element: { ...draft, createdBy: BOARD, version: 9 } },
    });
    expect(parsed.type === 'CREATE_ELEMENT' && 'createdBy' in parsed.payload.element).toBe(false);
  });

  it('requires an expected version for existing elements (spec 10.13)', () => {
    expect(ok({ type: 'MOVE_ELEMENT', elementId: ID, payload: { x: 1, y: 2 } })).toBe(false);
    expect(
      ok({ type: 'MOVE_ELEMENT', elementId: ID, expectedVersion: 3, payload: { x: 1, y: 2 } }),
    ).toBe(true);
  });

  it('rejects empty or unknown changes', () => {
    const update = (changes: unknown) =>
      ok({ type: 'UPDATE_ELEMENT', elementId: ID, expectedVersion: 1, payload: { changes } });
    expect(update({})).toBe(false);
    expect(update({ type: 'TEXT' })).toBe(false);
    expect(update({ version: 5 })).toBe(false);
    expect(update({ opacity: 0.5, properties: { text: 'x' } })).toBe(true);
  });

  it('limits operations per batch (spec 11)', () => {
    const op = { type: 'DELETE_ELEMENT', elementId: ID, expectedVersion: 1, payload: {} };
    const batch = (count: number) =>
      BoardOperationRequestSchema.safeParse({
        operationId: ID,
        boardId: BOARD,
        clientId: 'tab-1',
        baseRevision: '0',
        operations: Array.from({ length: count }, () => op),
      }).success;
    expect(batch(0)).toBe(false);
    expect(batch(MAX_OPERATIONS_PER_BATCH)).toBe(true);
    expect(batch(MAX_OPERATIONS_PER_BATCH + 1)).toBe(false);
  });
});

describe('parent changes', () => {
  it('accepts moving an element into or out of a group or frame', () => {
    const base = { type: 'UPDATE_ELEMENT', elementId: crypto.randomUUID(), expectedVersion: 1 };
    const parse = (parentId: unknown) =>
      ElementOperationSchema.safeParse({ ...base, payload: { changes: { parentId } } }).success;
    expect(parse(crypto.randomUUID())).toBe(true);
    expect(parse(null)).toBe(true);
    expect(parse('not-an-id')).toBe(false);
  });
});
