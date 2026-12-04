import { ENTITY_MAX_COLUMNS, type EntityColumn, type EntityElement } from '@board/contracts';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { connectHistory, undo } from '../../history/history-store';
import { addElement } from '../../model/editor-commands';
import {
  type EntityEditTarget,
  IDLE,
  resetEditorStores,
  useCanvasStore,
  useToolStore,
} from '../../stores';
import { EntityCellEditor } from './entity-cell-editor';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

const col = (id: string, name: string, type: string): EntityColumn => ({
  id,
  name,
  type,
  pk: false,
  fk: false,
});

let stopHistory: () => void = () => undefined;

function seed(columns: EntityColumn[]): string {
  const created = addElement('ENTITY', { x: 0, y: 0, width: 240, height: 100 }) as EntityElement;
  useCanvasStore.getState().update({ [created.id]: { properties: { columns } } });
  stopHistory = connectHistory();
  return created.id;
}

const entity = (id: string) => useCanvasStore.getState().elements[id] as EntityElement;
const interaction = () => useToolStore.getState().interaction;
const input = () => screen.getByRole<HTMLInputElement>('textbox');

function edit(id: string, target: EntityEditTarget) {
  act(() =>
    useToolStore.getState().setInteraction({ mode: 'EDITING_ENTITY', elementId: id, target }),
  );
}

function type(text: string) {
  fireEvent.change(input(), { target: { value: text } });
}

function press(key: string, shiftKey = false) {
  fireEvent.keyDown(input(), { key, shiftKey });
}

beforeEach(() => {
  resetEditorStores();
  useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: true });
  render(<EntityCellEditor />);
});

afterEach(() => {
  cleanup();
  stopHistory();
});

describe('EntityCellEditor', () => {
  it('commits the name on Tab and moves to the first column name, focused', () => {
    const id = seed([col('a', 'id', 'uuid'), col('b', 'email', 'text')]);
    edit(id, 'name');
    expect(input()).toHaveProperty('value', 'table');
    expect(document.activeElement).toBe(input());
    type('users');
    press('Tab');
    expect(entity(id).properties.name).toBe('users');
    expect(interaction()).toMatchObject({ target: { columnId: 'a', cell: 'name' } });
    expect(input().value).toBe('id');
    expect(document.activeElement).toBe(input());
  });

  it('walks name → type → next name with Tab and back with Shift+Tab', () => {
    const id = seed([col('a', 'id', 'uuid'), col('b', 'email', 'text')]);
    edit(id, { columnId: 'a', cell: 'name' });
    press('Tab');
    expect(input().value).toBe('uuid');
    type('bigint');
    press('Tab');
    expect(entity(id).properties.columns[0]!.type).toBe('bigint');
    expect(input().value).toBe('email');
    press('Tab', true);
    expect(input().value).toBe('bigint');
  });

  it('closes after the last type', () => {
    const id = seed([col('a', 'id', 'uuid')]);
    edit(id, { columnId: 'a', cell: 'type' });
    type('int');
    press('Tab');
    expect(entity(id).properties.columns[0]!.type).toBe('int');
    expect(interaction()).toEqual(IDLE);
  });

  it('adds a column on Enter in the last row and edits its name (two undo steps)', () => {
    const id = seed([col('a', 'id', 'uuid')]);
    edit(id, { columnId: 'a', cell: 'name' });
    type('key');
    press('Enter');
    const columns = entity(id).properties.columns;
    expect(columns.map((c) => c.name)).toEqual(['key', '']);
    expect(interaction()).toMatchObject({ target: { columnId: columns[1]!.id, cell: 'name' } });
    expect(input().value).toBe('');
    act(() => {
      undo();
    });
    expect(entity(id).properties.columns.map((c) => c.name)).toEqual(['key']);
    act(() => {
      undo();
    });
    expect(entity(id).properties.columns.map((c) => c.name)).toEqual(['id']);
  });

  it('closes on Enter in the last row at the column limit', () => {
    const many = Array.from({ length: ENTITY_MAX_COLUMNS }, (_, i) => col(`c${i}`, `n${i}`, 't'));
    const id = seed(many);
    edit(id, { columnId: `c${ENTITY_MAX_COLUMNS - 1}`, cell: 'name' });
    press('Enter');
    expect(entity(id).properties.columns).toHaveLength(ENTITY_MAX_COLUMNS);
    expect(interaction()).toEqual(IDLE);
  });

  it('deletes an empty column on Backspace and edits the previous name', () => {
    const id = seed([col('a', 'id', 'uuid'), col('b', '', '')]);
    edit(id, { columnId: 'b', cell: 'name' });
    press('Backspace');
    expect(entity(id).properties.columns.map((c) => c.id)).toEqual(['a']);
    expect(interaction()).toMatchObject({ target: { columnId: 'a', cell: 'name' } });
  });

  it('goes to the header when the deleted column was the first', () => {
    const id = seed([col('a', '', '')]);
    edit(id, { columnId: 'a', cell: 'name' });
    press('Backspace');
    expect(entity(id).properties.columns).toEqual([]);
    expect(interaction()).toMatchObject({ target: 'name' });
  });

  it('keeps a column whose type is not empty on Backspace', () => {
    const id = seed([col('a', '', 'uuid')]);
    edit(id, { columnId: 'a', cell: 'name' });
    press('Backspace');
    expect(entity(id).properties.columns).toHaveLength(1);
    expect(interaction()).toMatchObject({ target: { columnId: 'a', cell: 'name' } });
  });

  it('commits and closes on Escape and on blur', () => {
    const id = seed([col('a', 'id', 'uuid')]);
    edit(id, { columnId: 'a', cell: 'name' });
    type('pk');
    press('Escape');
    expect(entity(id).properties.columns[0]!.name).toBe('pk');
    expect(interaction()).toEqual(IDLE);
    edit(id, { columnId: 'a', cell: 'type' });
    type('int');
    fireEvent.blur(input());
    expect(entity(id).properties.columns[0]!.type).toBe('int');
    expect(interaction()).toEqual(IDLE);
  });

  it('adds no undo step for an unchanged cell', () => {
    const id = seed([col('a', 'id', 'uuid')]);
    const before = entity(id);
    edit(id, { columnId: 'a', cell: 'name' });
    press('Escape');
    act(() => {
      undo();
    });
    expect(entity(id)).toEqual(before);
  });

  it('stops editing when the column disappears', () => {
    const id = seed([col('a', 'id', 'uuid'), col('b', 'x', 'y')]);
    edit(id, { columnId: 'b', cell: 'name' });
    act(() =>
      useCanvasStore
        .getState()
        .update({ [id]: { properties: { columns: [col('a', 'id', 'uuid')] } } }),
    );
    expect(interaction()).toEqual(IDLE);
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});
