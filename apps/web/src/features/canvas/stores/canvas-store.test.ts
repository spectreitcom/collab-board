import type { CanvasElement } from '@board/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createConnectorElement, createElement } from '../model/element-model';
import { resetEditorStores, subscribeCanvasChanges, useCanvasStore } from '.';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const session = { boardId: BOARD, userId: USER, canEdit: true };
const context = (orderKey: string) => ({
  boardId: BOARD,
  userId: USER,
  orderKey,
  now: new Date('2026-12-02T10:00:00Z'),
});

function snapshot(): CanvasElement[] {
  const a = createElement('RECTANGLE', { x: 0, y: 0, width: 100, height: 100 }, context('a0'));
  const b = createElement('RECTANGLE', { x: 400, y: 0, width: 100, height: 100 }, context('a1'));
  // Stored end positions are stale: they are derived again when the board is loaded.
  const connector = createConnectorElement(
    { elementId: a.id, anchor: 'auto', x: -50, y: -50 },
    { elementId: b.id, anchor: 'auto', x: -50, y: -50 },
    context('a2'),
  );
  return [a, b, connector];
}

describe('canvas store', () => {
  let unsubscribe: (() => void) | null = null;
  beforeEach(() => {
    resetEditorStores();
    unsubscribe?.();
    unsubscribe = null;
  });

  it('can start twice from the same (frozen) snapshot and derives connector positions', () => {
    const elements = snapshot();
    useCanvasStore.getState().start(session, elements);
    // React StrictMode runs the editor effect twice with the same snapshot objects.
    expect(() => useCanvasStore.getState().start(session, elements)).not.toThrow();
    const connector = useCanvasStore.getState().elements[elements[2]!.id]!;
    expect(connector.type === 'CONNECTOR' && connector.properties.source.x).toBe(100);
  });

  it('reports local changes but not server state or derived connector geometry', () => {
    const elements = snapshot();
    const listener = vi.fn<(ids: readonly string[]) => void>();
    useCanvasStore.getState().start(session, elements);
    unsubscribe = subscribeCanvasChanges(({ ids }) => {
      listener(ids);
    });
    const [a, b, connector] = elements as [CanvasElement, CanvasElement, CanvasElement];

    useCanvasStore.getState().update({ [b.id]: { x: 600 } });
    expect(listener).toHaveBeenLastCalledWith([b.id]);

    useCanvasStore.getState().remove([a.id]);
    expect(listener).toHaveBeenLastCalledWith([a.id, connector.id]);

    listener.mockClear();
    useCanvasStore.getState().applyAuthoritative([{ ...b, x: 10 }], []);
    useCanvasStore.getState().acknowledge([{ ...b, version: 9 }]);
    expect(listener).not.toHaveBeenCalled();
    expect(useCanvasStore.getState().elements[b.id]).toMatchObject({ x: 10, version: 9 });
  });

  it('removes connectors of elements the server reports as gone', () => {
    const elements = snapshot();
    useCanvasStore.getState().start(session, elements);
    useCanvasStore.getState().applyAuthoritative([], [elements[0]!.id]);
    expect(useCanvasStore.getState().order).toEqual([elements[1]!.id]);
  });

  it('fills label fields of connectors saved before labels existed (so undo can clear them)', () => {
    const [a, b, connector] = snapshot();
    const labelsOf = (id: string) => {
      const element = useCanvasStore.getState().elements[id]!;
      if (element.type !== 'CONNECTOR') throw new Error('expected a connector');
      const { startLabel, middleLabel, endLabel } = element.properties;
      return { startLabel, middleLabel, endLabel };
    };
    const old = (element: CanvasElement): CanvasElement => {
      if (element.type !== 'CONNECTOR') return element;
      const { startLabel: _s, middleLabel: _m, endLabel: _e, ...properties } = element.properties;
      return { ...element, properties };
    };
    const empty = { startLabel: '', middleLabel: '', endLabel: '' };

    useCanvasStore.getState().start(session, [a!, b!, old(connector!)]);
    expect(labelsOf(connector!.id)).toEqual(empty);

    useCanvasStore.getState().reset();
    useCanvasStore.getState().start(session, [a!, b!]);
    useCanvasStore.getState().add([old(connector!)]);
    expect(labelsOf(connector!.id)).toEqual(empty);

    useCanvasStore.getState().applyAuthoritative([old({ ...connector!, version: 2 })], []);
    expect(labelsOf(connector!.id)).toEqual(empty);
  });

  it('keeps an entity unrotated with its height derived from its columns', () => {
    const entity = createElement('ENTITY', { x: 0, y: 0, width: 240, height: 1 }, context('a0'));
    if (entity.type !== 'ENTITY') throw new Error('expected an entity');
    useCanvasStore.getState().start(session, [entity]);

    useCanvasStore.getState().update({ [entity.id]: { width: 300, height: 400, rotation: 30 } });
    let stored = useCanvasStore.getState().elements[entity.id]!;
    expect(stored).toMatchObject({ width: 300, rotation: 0 });
    expect(stored.height).toBeCloseTo(58.8);

    const columns = [
      ...entity.properties.columns,
      { id: 'c2', name: 'name', type: 'text', pk: false, fk: false },
      { id: 'c3', name: 'email', type: 'text', pk: false, fk: false },
    ];
    useCanvasStore.getState().update({ [entity.id]: { properties: { columns } } });
    stored = useCanvasStore.getState().elements[entity.id]!;
    expect(stored.height).toBeCloseTo(114.8);
  });
});
