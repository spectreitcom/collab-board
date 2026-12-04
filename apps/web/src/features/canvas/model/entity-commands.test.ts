import { ENTITY_MAX_COLUMNS, type EntityElement } from '@board/contracts';
import { beforeEach, describe, expect, it } from 'vitest';

import { connectHistory, undo } from '../history/history-store';
import { resetEditorStores, useCanvasStore, useSelectionStore, useToolStore } from '../stores';
import { parseClipboard, pasteElements, serializeSelection } from './clipboard';
import { activateElement, addConnector, addElement } from './editor-commands';
import {
  addEntityColumn,
  deleteEntityColumn,
  moveEntityColumn,
  renameEntity,
  setEntityFontSize,
  updateEntityColumn,
} from './entity-commands';
import { entityHeight } from '@board/canvas-engine';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

function start(canEdit = true) {
  resetEditorStores();
  useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit });
}

const entity = (id: string) => useCanvasStore.getState().elements[id] as EntityElement;
const names = (id: string) => entity(id).properties.columns.map((c) => c.name);

/** Seeds an entity with three columns, then starts recording history (the seed is not undoable). */
function makeEntity(onHistory?: (stop: () => void) => void): EntityElement {
  const created = addElement('ENTITY', { x: 0, y: 0, width: 240, height: 100 }) as EntityElement;
  // Seed two more columns: id (pk), a, b.
  const id = created.id;
  const first = created.properties.columns[0]!;
  useCanvasStore.getState().update({
    [id]: {
      properties: {
        columns: [
          first,
          { id: 'ca', name: 'a', type: 'text', pk: false, fk: false },
          { id: 'cb', name: 'b', type: 'int', pk: false, fk: false },
        ],
      },
    },
  });
  onHistory?.(connectHistory());
  return entity(id);
}

describe('entity commands', () => {
  let stop: (() => void) | null = null;
  beforeEach(() => {
    start();
    return () => stop?.();
  });

  it('renames the entity in one undo step', () => {
    const e = makeEntity((s) => (stop = s));
    renameEntity(e.id, 'users');
    expect(entity(e.id).properties.name).toBe('users');
    undo();
    expect(entity(e.id).properties.name).not.toBe('users');
  });

  it('updates one column cell, one undo step', () => {
    const e = makeEntity((s) => (stop = s));
    updateEntityColumn(e.id, 'ca', { name: 'email', pk: true });
    expect(entity(e.id).properties.columns[1]).toMatchObject({
      id: 'ca',
      name: 'email',
      type: 'text',
      pk: true,
    });
    undo();
    expect(entity(e.id).properties.columns[1]).toMatchObject({ name: 'a', pk: false });
  });

  it('adds a column after another, derives height, undoes in one step', () => {
    const e = makeEntity((s) => (stop = s));
    const newId = addEntityColumn(e.id, 'ca');
    expect(newId).not.toBe('');
    expect(newId.length).toBeLessThanOrEqual(32);
    const after = entity(e.id);
    expect(after.properties.columns.map((c) => c.id)).toEqual([
      e.properties.columns[0]!.id,
      'ca',
      newId,
      'cb',
    ]);
    expect(after.properties.columns[2]).toMatchObject({ name: '', type: '', pk: false, fk: false });
    expect(after.height).toBe(entityHeight(after.properties.fontSize, 4));
    undo();
    expect(entity(e.id).properties.columns).toHaveLength(3);
    expect(entity(e.id).height).toBe(entityHeight(e.properties.fontSize, 3));
  });

  it('appends when afterColumnId is null', () => {
    const e = makeEntity((s) => (stop = s));
    const newId = addEntityColumn(e.id, null);
    const ids = entity(e.id).properties.columns.map((c) => c.id);
    expect(ids[ids.length - 1]).toBe(newId);
  });

  it('is a no-op at the column limit', () => {
    const e = makeEntity((s) => (stop = s));
    const columns = Array.from({ length: ENTITY_MAX_COLUMNS }, (_, i) => ({
      id: `c${i}`,
      name: `n${i}`,
      type: '',
      pk: false,
      fk: false,
    }));
    useCanvasStore.getState().update({ [e.id]: { properties: { columns } } });
    expect(addEntityColumn(e.id, null)).toBe('');
    expect(entity(e.id).properties.columns).toHaveLength(ENTITY_MAX_COLUMNS);
  });

  it('deletes a column and shrinks the height, one undo step', () => {
    const e = makeEntity((s) => (stop = s));
    deleteEntityColumn(e.id, 'ca');
    expect(names(e.id)).toEqual(['id', 'b']);
    expect(entity(e.id).height).toBe(entityHeight(e.properties.fontSize, 2));
    undo();
    expect(names(e.id)).toEqual(['id', 'a', 'b']);
    expect(entity(e.id).height).toBe(entityHeight(e.properties.fontSize, 3));
  });

  it('moves a column up or down; edges are no-ops', () => {
    const e = makeEntity((s) => (stop = s));
    moveEntityColumn(e.id, 'ca', 1);
    expect(names(e.id)).toEqual(['id', 'b', 'a']);
    undo();
    expect(names(e.id)).toEqual(['id', 'a', 'b']);
    moveEntityColumn(e.id, 'id', -1);
    moveEntityColumn(e.id, 'cb', 1);
    expect(names(e.id)).toEqual(['id', 'a', 'b']);
  });

  it('sets the font size with the derived height, one undo step', () => {
    const e = makeEntity((s) => (stop = s));
    setEntityFontSize(e.id, 20);
    expect(entity(e.id).properties.fontSize).toBe(20);
    expect(entity(e.id).height).toBe(entityHeight(20, 3));
    undo();
    expect(entity(e.id).properties.fontSize).toBe(e.properties.fontSize);
    expect(entity(e.id).height).toBe(entityHeight(e.properties.fontSize, 3));
  });

  it('keeps back-to-back commands as separate undo steps', () => {
    const e = makeEntity((s) => (stop = s));
    updateEntityColumn(e.id, 'ca', { name: 'email' });
    const newId = addEntityColumn(e.id, 'ca');
    updateEntityColumn(e.id, newId, { name: 'zip' });
    undo();
    expect(names(e.id)).toEqual(['id', 'email', '', 'b']);
    undo();
    expect(names(e.id)).toEqual(['id', 'email', 'b']);
    undo();
    expect(names(e.id)).toEqual(['id', 'a', 'b']);
  });

  it('ignores unknown ids and non-entities', () => {
    const e = makeEntity((s) => (stop = s));
    const rect = addElement('RECTANGLE', { x: 0, y: 0, width: 50, height: 50 })!;
    expect(addEntityColumn(rect.id, null)).toBe('');
    expect(addEntityColumn('missing', null)).toBe('');
    deleteEntityColumn(e.id, 'missing');
    updateEntityColumn(e.id, 'missing', { name: 'x' });
    renameEntity(rect.id, 'x');
    expect(names(e.id)).toEqual(['id', 'a', 'b']);
  });

  it('changes nothing on a read-only board', () => {
    const e = makeEntity((s) => (stop = s));
    useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: false });
    useCanvasStore.setState({ elements: { [e.id]: e }, order: [e.id] });
    renameEntity(e.id, 'x');
    expect(addEntityColumn(e.id, null)).toBe('');
    deleteEntityColumn(e.id, 'ca');
    moveEntityColumn(e.id, 'ca', 1);
    setEntityFontSize(e.id, 20);
    updateEntityColumn(e.id, 'ca', { name: 'z' });
    expect(entity(e.id)).toEqual(e);
  });
});

describe('pasting a connector without its entity', () => {
  beforeEach(() => start());

  it('drops the column id of the end that becomes free', () => {
    const e = makeEntity();
    const rect = addElement('RECTANGLE', { x: 400, y: 0, width: 50, height: 50 })!;
    const connector = addConnector(
      { elementId: e.id, anchor: 'auto', columnId: 'ca', x: 0, y: 0 },
      { elementId: rect.id, anchor: 'auto', x: 400, y: 0 },
    )!;
    useSelectionStore.getState().select([connector.id]);
    const content = parseClipboard(serializeSelection()!)!;
    const [pasted] = pasteElements(content, null, { x: 0, y: 0 });
    const copy = useCanvasStore.getState().elements[pasted!]!;
    if (copy.type !== 'CONNECTOR') throw new Error('expected connector');
    expect(copy.properties.source.elementId).toBeNull();
    expect(copy.properties.source.columnId).toBeUndefined();
    expect(copy.properties.target.elementId).toBeNull();
  });
});

describe('double click on an entity', () => {
  beforeEach(() => start());
  const interaction = () => useToolStore.getState().interaction;

  it('edits the name from the header', () => {
    const e = makeEntity();
    activateElement(e.id, { x: 100, y: 10 });
    expect(interaction()).toEqual({ mode: 'EDITING_ENTITY', elementId: e.id, target: 'name' });
    expect(useSelectionStore.getState().selectedIds).toEqual([e.id]);
  });

  it('edits the name or type cell under the pointer', () => {
    const e = makeEntity();
    // Header 30.8, rows 28 high: y = 70 is the second row ("a").
    activateElement(e.id, { x: 40, y: 70 });
    expect(interaction()).toMatchObject({ target: { columnId: 'ca', cell: 'name' } });
    activateElement(e.id, { x: 230, y: 70 });
    expect(interaction()).toMatchObject({ target: { columnId: 'ca', cell: 'type' } });
  });

  it('does not edit without a point, on a locked entity or on a read-only board', () => {
    const e = makeEntity();
    activateElement(e.id);
    expect(interaction().mode).toBe('IDLE');
    useCanvasStore.getState().update({ [e.id]: { locked: true } });
    activateElement(e.id, { x: 100, y: 10 });
    expect(interaction().mode).toBe('IDLE');
    const other = makeEntity();
    useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: false });
    useCanvasStore.setState({ elements: { [other.id]: other }, order: [other.id] });
    activateElement(other.id, { x: 100, y: 10 });
    expect(interaction().mode).toBe('IDLE');
  });
});
