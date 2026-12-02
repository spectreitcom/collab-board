import { ElementOperationSchema, type ShapeElement, type ShapeProperties } from '@board/contracts';
import { describe, expect, it } from 'vitest';

import { createElement } from '../model/element-model';
import { diffElement, toDraft } from './operation-diff';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

const base: ShapeElement = {
  ...(createElement(
    'RECTANGLE',
    { x: 0, y: 0, width: 100, height: 50 },
    { boardId: BOARD, userId: USER, orderKey: 'a0', now: new Date('2026-12-02T10:00:00Z') },
  ) as ShapeElement),
  version: 3,
};

function diff(
  changes: Partial<Omit<ShapeElement, 'properties'>> & { properties?: Partial<ShapeProperties> },
) {
  const current: ShapeElement = {
    ...base,
    ...changes,
    properties: { ...base.properties, ...changes.properties },
  };
  const result = diffElement(base, current);
  if (result) expect(ElementOperationSchema.safeParse(result.operation).success).toBe(true);
  return result;
}

describe('diffElement', () => {
  it('creates new elements without server-assigned fields', () => {
    const result = diffElement(undefined, base)!;
    expect(result.operation).toEqual({
      type: 'CREATE_ELEMENT',
      elementId: base.id,
      payload: { element: toDraft(base) },
    });
    expect('version' in toDraft(base)).toBe(false);
    expect(ElementOperationSchema.safeParse(result.operation).success).toBe(true);
  });

  it('deletes removed elements with the confirmed version', () => {
    expect(diffElement(base, undefined)?.operation).toEqual({
      type: 'DELETE_ELEMENT',
      elementId: base.id,
      expectedVersion: 3,
      payload: {},
    });
  });

  it('returns nothing when the element is unchanged', () => {
    expect(diff({})).toBeNull();
    expect(diff({ updatedAt: '2030-01-01T00:00:00.000Z' })).toBeNull();
  });

  it('picks the narrowest operation type', () => {
    expect(diff({ x: 5, y: 6 })?.operation).toMatchObject({
      type: 'MOVE_ELEMENT',
      payload: { x: 5, y: 6 },
    });
    expect(diff({ width: 300 })?.operation).toMatchObject({
      type: 'RESIZE_ELEMENT',
      payload: { x: 0, y: 0, width: 300, height: 50 },
    });
    expect(diff({ rotation: 45, x: 3 })?.operation).toMatchObject({
      type: 'ROTATE_ELEMENT',
      payload: { x: 3, y: 0, rotation: 45 },
    });
    expect(diff({ orderKey: 'a5' })?.operation).toMatchObject({
      type: 'REORDER_ELEMENT',
      payload: { orderKey: 'a5' },
    });
  });

  it('sends only changed fields and properties in updates', () => {
    expect(diff({ opacity: 0.5, properties: { fillColor: '#ff0000' } })?.operation).toEqual({
      type: 'UPDATE_ELEMENT',
      elementId: base.id,
      expectedVersion: 3,
      payload: { changes: { opacity: 0.5, properties: { fillColor: '#ff0000' } } },
    });
  });

  it('unlocks first when an unlocked element was also edited', () => {
    const locked = { ...base, locked: true };
    const result = diffElement(locked, { ...base, x: 10 })!;
    expect(result).toEqual({
      operation: {
        type: 'UPDATE_ELEMENT',
        elementId: base.id,
        expectedVersion: 3,
        payload: { changes: { locked: false } },
      },
      partial: true,
    });
    expect(diffElement(locked, base)?.partial).toBe(false);
  });

  it('restores elements deleted on the server instead of creating them again', () => {
    const deleted = { ...base, version: 4, deletedAt: '2026-12-02T11:00:00.000Z' };
    expect(diffElement(undefined, base, deleted)).toEqual({
      operation: { type: 'RESTORE_ELEMENT', elementId: base.id, expectedVersion: 4, payload: {} },
      partial: false,
    });
    // Further differences follow once the restore is committed.
    expect(diffElement(undefined, { ...base, x: 5 }, deleted)?.partial).toBe(true);
  });
});
