import type { ConnectorElement, EntityColumn, EntityElement } from '@board/contracts';
import { beforeEach, describe, expect, it } from 'vitest';

import { addElement, orderedElements, setTool } from '../model/editor-commands';
import { resetEditorStores, useCanvasStore, useToolStore } from '../stores';
import { TOOLS, type ToolContext } from './index';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

const at = (x: number, y: number): ToolContext => ({
  screen: { x, y },
  world: { x, y },
  shiftKey: false,
  altKey: false,
  targetId: null,
});

const column = (id: string, name: string, fk = false): EntityColumn => ({
  id,
  name,
  type: 'int',
  pk: false,
  fk,
});

/** Entity at (x, 0), 240 wide, font 14: header 0–30.8, row 0 at 30.8–58.8, row 1 at 58.8–86.8. */
function makeEntity(x: number, columns: EntityColumn[]): EntityElement {
  const created = addElement('ENTITY', { x, y: 0, width: 240, height: 100 }) as EntityElement;
  useCanvasStore.getState().update({ [created.id]: { properties: { columns } } });
  return useCanvasStore.getState().elements[created.id] as EntityElement;
}

const HEADER_Y = 15;
const ROW_Y = [45, 72] as const;

function drag(from: [number, number], to: [number, number]): void {
  setTool('connector');
  TOOLS.connector.onPointerDown(at(...from));
  TOOLS.connector.onPointerMove(at(...to));
  TOOLS.connector.onPointerUp(at(...to));
}

const connectors = () =>
  orderedElements().filter((e): e is ConnectorElement => e.type === 'CONNECTOR');

describe('connector tool on entity columns', () => {
  beforeEach(() => {
    resetEditorStores();
    useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: true });
  });

  it('attaches both ends to the columns under the pointer', () => {
    const a = makeEntity(0, [column('a0', 'id'), column('a1', 'user_id')]);
    const b = makeEntity(400, [column('b0', 'id'), column('b1', 'name')]);
    drag([100, ROW_Y[1]], [500, ROW_Y[0]]);
    const [created] = connectors();
    expect(created?.properties.source).toMatchObject({
      elementId: a.id,
      columnId: 'a1',
      anchor: 'auto',
    });
    expect(created?.properties.target).toMatchObject({
      elementId: b.id,
      columnId: 'b0',
      anchor: 'auto',
    });
  });

  it('tracks the hovered row while connecting', () => {
    makeEntity(0, [column('a0', 'id')]);
    const b = makeEntity(400, [column('b0', 'id'), column('b1', 'name')]);
    setTool('connector');
    TOOLS.connector.onPointerDown(at(100, ROW_Y[0]));
    TOOLS.connector.onPointerMove(at(500, ROW_Y[1]));
    expect(useToolStore.getState().interaction).toMatchObject({
      mode: 'CONNECTING_ELEMENTS',
      targetId: b.id,
      targetColumnId: 'b1',
    });
    TOOLS.connector.onPointerMove(at(500, HEADER_Y));
    expect(useToolStore.getState().interaction).toMatchObject({
      targetId: b.id,
      targetColumnId: null,
    });
  });

  it('attaches to the entity side when released on the header', () => {
    makeEntity(0, [column('a0', 'id')]);
    const b = makeEntity(400, [column('b0', 'id')]);
    drag([100, ROW_Y[0]], [500, HEADER_Y]);
    const target = connectors()[0]?.properties.target;
    expect(target?.elementId).toBe(b.id);
    expect(target).not.toHaveProperty('columnId');
  });

  it('creates a self-relation between two rows of one entity', () => {
    const a = makeEntity(0, [column('a0', 'id'), column('a1', 'manager_id')]);
    drag([100, ROW_Y[1]], [100, ROW_Y[0]]);
    const [created] = connectors();
    expect(created?.properties.source).toMatchObject({ elementId: a.id, columnId: 'a1' });
    expect(created?.properties.target).toMatchObject({ elementId: a.id, columnId: 'a0' });
  });

  it('creates nothing when released on the same row', () => {
    makeEntity(0, [column('a0', 'id'), column('a1', 'manager_id')]);
    drag([20, ROW_Y[1]], [200, ROW_Y[1]]);
    expect(connectors()).toHaveLength(0);
  });

  it('creates nothing between a row and the header of the same entity', () => {
    makeEntity(0, [column('a0', 'id'), column('a1', 'manager_id')]);
    drag([100, ROW_Y[1]], [100, HEADER_Y]);
    expect(connectors()).toHaveLength(0);
    drag([100, HEADER_Y], [100, ROW_Y[1]]);
    expect(connectors()).toHaveLength(0);
  });

  it('never attaches both ends to one rectangle (unchanged: the target stays free)', () => {
    const rect = addElement('RECTANGLE', { x: 0, y: 0, width: 200, height: 100 })!;
    drag([10, 10], [190, 90]);
    const created = connectors();
    expect(created).toHaveLength(1);
    expect(created[0]?.properties.source.elementId).toBe(rect.id);
    expect(created[0]?.properties.target.elementId).toBeNull();
  });

  it('gives column-to-column relations default ER heads', () => {
    makeEntity(0, [column('a0', 'id'), column('a1', 'user_id', true)]);
    makeEntity(400, [column('b0', 'id')]);
    drag([100, ROW_Y[1]], [500, ROW_Y[0]]);
    expect(connectors()[0]?.properties).toMatchObject({
      startArrowhead: 'er-many',
      endArrowhead: 'er-only-one',
    });
  });

  it('keeps the tool heads when one end is not on a column', () => {
    makeEntity(0, [column('a0', 'id'), column('a1', 'user_id', true)]);
    makeEntity(400, [column('b0', 'id')]);
    drag([100, ROW_Y[1]], [500, HEADER_Y]);
    expect(connectors()[0]?.properties).toMatchObject({
      startArrowhead: 'none',
      endArrowhead: 'arrow',
    });
  });
});
