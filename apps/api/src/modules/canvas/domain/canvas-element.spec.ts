import { UserId } from '../../../shared/domain';
import { CanvasElement, type EditContext, ElementId, type NewElementInput } from './canvas-element';
import {
  ElementDeletedException,
  ElementLockedException,
  ElementNotDeletedException,
  ElementVersionConflictException,
  InvalidParentException,
  InvalidElementException,
  UnsupportedElementTypeException,
} from './canvas.exceptions';
import { type ElementTypeRules, isElementType } from './element-rules';

/** Accepts any object with a string `text` (or connector endpoints); minimum size 10×10. */
const rules: ElementTypeRules = {
  validateProperties: (_type, properties) =>
    typeof properties === 'object' && properties !== null && !('invalid' in properties)
      ? { ok: true, properties: properties as Record<string, unknown> }
      : { ok: false, message: 'Invalid properties' },
  minSize: () => ({ width: 10, height: 10 }),
};

const actor = UserId.generate();
const other = UserId.generate();
const t0 = new Date('2026-12-01T10:00:00Z');
const t1 = new Date('2026-12-01T10:05:00Z');
const ctx: EditContext = { actor, now: t0, rules };
const later: EditContext = { actor: other, now: t1, rules };

function input(overrides: Partial<NewElementInput> = {}): NewElementInput {
  return {
    id: ElementId.generate(),
    type: 'STICKY_NOTE',
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    rotation: 0,
    orderKey: 'a0',
    opacity: 1,
    locked: false,
    visible: true,
    parentId: null,
    properties: { text: 'hello' },
    ...overrides,
  };
}

describe('CanvasElement', () => {
  it('is created at version 1 with server-assigned authorship', () => {
    const element = CanvasElement.create('board-1', input(), ctx);
    const s = element.toSnapshot();
    expect(s).toMatchObject({ version: 1, createdBy: actor, updatedBy: actor, deletedAt: null });
    expect(s.createdAt).toEqual(t0);
  });

  it('validates geometry, opacity, order key and properties (spec 10.13)', () => {
    const create = (o: Partial<NewElementInput>) => () => CanvasElement.create('b', input(o), ctx);
    expect(create({ x: Number.NaN })).toThrow(InvalidElementException);
    expect(create({ y: Number.POSITIVE_INFINITY })).toThrow(InvalidElementException);
    expect(create({ x: 2_000_000 })).toThrow(InvalidElementException);
    expect(create({ width: 5 })).toThrow(InvalidElementException);
    expect(create({ rotation: 360 })).toThrow(InvalidElementException);
    expect(create({ opacity: 1.5 })).toThrow(InvalidElementException);
    expect(create({ orderKey: 'a-0' })).toThrow(InvalidElementException);
    expect(create({ properties: { invalid: true } })).toThrow(InvalidElementException);
    expect(create({ type: 'LINE' })).toThrow(UnsupportedElementTypeException);
    const id = ElementId.generate();
    expect(create({ id, parentId: id })).toThrow(InvalidParentException);
  });

  it('accepts the flowchart symbol types', () => {
    const element = CanvasElement.create('b', input({ type: 'TERMINATOR' }), ctx);
    expect(element.toSnapshot().type).toBe('TERMINATOR');
    for (const type of ['TERMINATOR', 'PARALLELOGRAM', 'SUBPROCESS', 'PREPARATION']) {
      expect(isElementType(type)).toBe(true);
    }
  });

  it('applies changes, merges properties and increments the version', () => {
    const element = CanvasElement.create('b', input(), ctx);
    element.change(1, { x: 50, properties: { color: '#000000' } }, later);
    const s = element.toSnapshot();
    expect(s).toMatchObject({ x: 50, version: 2, updatedBy: other, createdBy: actor });
    expect(s.properties).toEqual({ text: 'hello', color: '#000000' });
    expect(s.updatedAt).toEqual(t1);
  });

  it('rejects a stale expected version (optimistic concurrency)', () => {
    const element = CanvasElement.create('b', input(), ctx);
    element.change(1, { x: 1 }, ctx);
    expect(() => element.change(1, { x: 2 }, later)).toThrow(ElementVersionConflictException);
    expect(() => element.delete(1, later)).toThrow(ElementVersionConflictException);
  });

  it('keeps the element unchanged when a change is invalid', () => {
    const element = CanvasElement.create('b', input(), ctx);
    expect(() => element.change(1, { width: 1 }, later)).toThrow(InvalidElementException);
    expect(element.toSnapshot()).toMatchObject({ width: 100, version: 1 });
  });

  it('accepts only unlocking while locked', () => {
    const element = CanvasElement.create('b', input({ locked: true }), ctx);
    expect(() => element.change(1, { x: 5 }, later)).toThrow(ElementLockedException);
    expect(() => element.change(1, { locked: false, x: 5 }, later)).toThrow(ElementLockedException);
    expect(() => element.delete(1, later)).toThrow(ElementLockedException);
    element.change(1, { locked: false }, later);
    element.change(2, { x: 5 }, later);
    expect(element.toSnapshot()).toMatchObject({ locked: false, x: 5, version: 3 });
  });

  it('soft-deletes, refuses edits of deleted elements and restores them', () => {
    const element = CanvasElement.create('b', input(), ctx);
    element.delete(1, later);
    expect(element.isDeleted).toBe(true);
    expect(element.version).toBe(2);
    expect(() => element.change(2, { x: 1 }, later)).toThrow(ElementDeletedException);
    element.restoreDeleted(2, later);
    expect(element.isDeleted).toBe(false);
    expect(element.version).toBe(3);
    expect(() => element.restoreDeleted(3, later)).toThrow(ElementNotDeletedException);
  });

  it('cascade deletion ignores locks and is idempotent', () => {
    const connector = CanvasElement.create('b', input({ type: 'CONNECTOR', locked: true }), ctx);
    connector.deleteByCascade(later);
    connector.deleteByCascade(later);
    expect(connector.isDeleted).toBe(true);
    expect(connector.version).toBe(2);
  });

  it('exposes the elements a connector is attached to', () => {
    const a = ElementId.generate();
    const connector = CanvasElement.create(
      'b',
      input({
        type: 'CONNECTOR',
        properties: { source: { elementId: a }, target: { elementId: null } },
      }),
      ctx,
    );
    expect(connector.referencedElementIds).toEqual([a]);
    expect(connector.isAttachedToAny(new Set([a]))).toBe(true);
    expect(CanvasElement.create('b', input(), ctx).referencedElementIds).toEqual([]);
  });
});
