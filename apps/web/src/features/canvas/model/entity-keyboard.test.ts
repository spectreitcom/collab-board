import type { EntityColumn, EntityElement } from '@board/contracts';
import { describe, expect, it } from 'vitest';

import { createElement } from './element-model';
import { nextEntityTarget, shouldDeleteOnBackspace } from './entity-keyboard';

const context = {
  boardId: '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d',
  userId: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  orderKey: 'a0',
  now: new Date('2026-12-01T10:00:00.000Z'),
};

const column = (id: string, name = id, type = 'int'): EntityColumn => ({
  id,
  name,
  type,
  pk: false,
  fk: false,
});

function entity(columns: EntityColumn[]): EntityElement {
  const created = createElement('ENTITY', { x: 0, y: 0, width: 240, height: 1 }, context);
  if (created.type !== 'ENTITY') throw new Error('expected an entity');
  return { ...created, properties: { ...created.properties, columns } };
}

const table = entity([column('a'), column('b'), column('c')]);
const cell = (columnId: string, which: 'name' | 'type') => ({ columnId, cell: which });

describe('nextEntityTarget: Tab', () => {
  it('moves from the header to the first name', () => {
    expect(nextEntityTarget(table, 'name', 'Tab')).toEqual({ target: cell('a', 'name') });
  });

  it('moves name → type → next row name', () => {
    expect(nextEntityTarget(table, cell('a', 'name'), 'Tab')).toEqual({
      target: cell('a', 'type'),
    });
    expect(nextEntityTarget(table, cell('a', 'type'), 'Tab')).toEqual({
      target: cell('b', 'name'),
    });
  });

  it('closes the editor after the last type', () => {
    expect(nextEntityTarget(table, cell('c', 'type'), 'Tab')).toBeNull();
  });

  it('closes the editor from the header of an entity without columns', () => {
    expect(nextEntityTarget(entity([]), 'name', 'Tab')).toBeNull();
  });
});

describe('nextEntityTarget: Shift+Tab', () => {
  it('moves type → name → previous row type', () => {
    expect(nextEntityTarget(table, cell('b', 'type'), 'ShiftTab')).toEqual({
      target: cell('b', 'name'),
    });
    expect(nextEntityTarget(table, cell('b', 'name'), 'ShiftTab')).toEqual({
      target: cell('a', 'type'),
    });
  });

  it('moves from the first name to the header', () => {
    expect(nextEntityTarget(table, cell('a', 'name'), 'ShiftTab')).toEqual({ target: 'name' });
  });

  it('closes the editor from the header', () => {
    expect(nextEntityTarget(table, 'name', 'ShiftTab')).toBeNull();
  });
});

describe('nextEntityTarget: Enter', () => {
  it('moves to the next row name from either cell', () => {
    expect(nextEntityTarget(table, cell('a', 'name'), 'Enter')).toEqual({
      target: cell('b', 'name'),
    });
    expect(nextEntityTarget(table, cell('b', 'type'), 'Enter')).toEqual({
      target: cell('c', 'name'),
    });
  });

  it('moves from the header to the first name', () => {
    expect(nextEntityTarget(table, 'name', 'Enter')).toEqual({ target: cell('a', 'name') });
  });

  it('asks for a new column after the last row', () => {
    expect(nextEntityTarget(table, cell('c', 'name'), 'Enter')).toMatchObject({ addAfter: 'c' });
    expect(nextEntityTarget(table, cell('c', 'type'), 'Enter')).toMatchObject({ addAfter: 'c' });
  });

  it('closes the editor from the header of an entity without columns', () => {
    expect(nextEntityTarget(entity([]), 'name', 'Enter')).toBeNull();
  });
});

describe('nextEntityTarget: missing column', () => {
  it('closes the editor when the edited column no longer exists', () => {
    expect(nextEntityTarget(table, cell('gone', 'name'), 'Tab')).toBeNull();
    expect(nextEntityTarget(table, cell('gone', 'name'), 'Enter')).toBeNull();
  });
});

describe('shouldDeleteOnBackspace', () => {
  it('deletes only when both name and type are empty', () => {
    expect(shouldDeleteOnBackspace(column('x', '', ''))).toBe(true);
    expect(shouldDeleteOnBackspace(column('x', 'id', ''))).toBe(false);
    expect(shouldDeleteOnBackspace(column('x', '', 'uuid'))).toBe(false);
    expect(shouldDeleteOnBackspace(column('x', 'id', 'uuid'))).toBe(false);
  });
});
