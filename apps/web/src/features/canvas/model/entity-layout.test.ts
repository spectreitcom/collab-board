import type { EntityColumn, EntityElement } from '@board/contracts';
import { describe, expect, it } from 'vitest';

import { createElement } from './element-model';
import {
  entityCellAt,
  entityCellRect,
  entityColumnAt,
  entityTypeColumnX,
  withEntityHeight,
} from './entity-layout';

const context = {
  boardId: '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d',
  userId: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  orderKey: 'a0',
  now: new Date('2026-12-01T10:00:00.000Z'),
};

/** Deterministic measure: every glyph is half an em wide. */
const measure = (text: string, fontSize: number) => text.length * fontSize * 0.5;

const column = (id: string, name: string, type = 'int'): EntityColumn => ({
  id,
  name,
  type,
  pk: false,
  fk: false,
});

function entity(columns: EntityColumn[], width = 240): EntityElement {
  const created = createElement('ENTITY', { x: 100, y: 50, width, height: 1 }, context);
  if (created.type !== 'ENTITY') throw new Error('expected an entity');
  return { ...created, properties: { ...created.properties, columns } };
}

describe('withEntityHeight', () => {
  it('derives the height from the font size and the column count', () => {
    const three = entity([column('a', 'id'), column('b', 'name'), column('c', 'email')]);
    expect(withEntityHeight(three).height).toBeCloseTo(114.8);
  });

  it('keeps one row of height when there are no columns', () => {
    expect(withEntityHeight(entity([])).height).toBeCloseTo(58.8);
  });
});

describe('entityTypeColumnX', () => {
  it('places the type column after the widest name, the marker column and a gap', () => {
    const e = entity([column('a', 'id'), column('b', 'created_at')]);
    // padding 10 + marker 22.4 + widest name 10 × 7 + gap 14
    expect(entityTypeColumnX(e, measure)).toBeCloseTo(10 + 22.4 + 70 + 14);
  });

  it('never leaves the type column less than a third of the entity', () => {
    const e = entity([column('a', 'a_very_long_column_name_that_does_not_fit')]);
    const x = entityTypeColumnX(e, measure);
    expect(x).toBeLessThanOrEqual((240 * 2) / 3);
  });
});

describe('entityCellAt', () => {
  const e = entity([column('a', 'id'), column('b', 'created_at')]);
  const split = entityTypeColumnX(e, measure);

  it('reports the header', () => {
    expect(entityCellAt(e, { x: 150, y: 60 }, measure)).toBe('header');
  });

  it('reports the name and type cells of a row', () => {
    const y = 50 + 30.8 + 14;
    expect(entityCellAt(e, { x: 100 + split - 5, y }, measure)).toEqual({ row: 0, cell: 'name' });
    expect(entityCellAt(e, { x: 100 + split + 5, y }, measure)).toEqual({ row: 0, cell: 'type' });
    expect(entityCellAt(e, { x: 100 + split + 5, y: y + 28 }, measure)).toEqual({
      row: 1,
      cell: 'type',
    });
  });

  it('returns null outside the entity', () => {
    expect(entityCellAt(e, { x: 50, y: 60 }, measure)).toBeNull();
    expect(entityCellAt(e, { x: 150, y: 500 }, measure)).toBeNull();
  });
});

describe('entityCellRect', () => {
  const e = entity([column('a', 'id'), column('b', 'created_at')]);
  const split = entityTypeColumnX(e, measure);

  it('covers the header inside the padding', () => {
    expect(entityCellRect(e, 'name', measure)).toEqual({
      x: 110,
      y: 50,
      width: 220,
      height: expect.closeTo(30.8) as number,
    });
  });

  it('covers the name and type cells of a row', () => {
    const name = entityCellRect(e, { columnId: 'b', cell: 'name' }, measure)!;
    expect(name.x).toBeCloseTo(100 + 10 + 22.4);
    expect(name.y).toBeCloseTo(50 + 30.8 + 28);
    expect(name.width).toBeCloseTo(split - 32.4 - 7);
    expect(name.height).toBeCloseTo(28);
    const type = entityCellRect(e, { columnId: 'b', cell: 'type' }, measure)!;
    expect(type.x).toBeCloseTo(100 + split);
    expect(type.width).toBeCloseTo(240 - 10 - split);
  });

  it('returns null for a missing column', () => {
    expect(entityCellRect(e, { columnId: 'gone', cell: 'name' }, measure)).toBeNull();
  });
});

describe('entityColumnAt', () => {
  // Entity at (100, 50): header 50–80.8, row 0 80.8–108.8, row 1 108.8–136.8.
  const e = entity([column('a', 'id'), column('b', 'created_at')]);

  it('gives the id of the column under the point', () => {
    expect(entityColumnAt(e, { x: 150, y: 95 })).toBe('a');
    expect(entityColumnAt(e, { x: 330, y: 120 })).toBe('b');
  });

  it('is null on the header and outside the rows', () => {
    expect(entityColumnAt(e, { x: 150, y: 60 })).toBeNull();
    expect(entityColumnAt(e, { x: 150, y: 140 })).toBeNull();
    expect(entityColumnAt(e, { x: 50, y: 95 })).toBeNull();
  });
});
