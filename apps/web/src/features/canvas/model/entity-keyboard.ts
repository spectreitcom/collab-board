import type { EntityColumn, EntityElement } from '@board/contracts';

import type { EntityEditTarget } from '../stores';

export type EntityEditKey = 'Tab' | 'ShiftTab' | 'Enter';

/**
 * Where the in-place entity editor goes after `key` (spec "Editing on the board"): Tab moves name → type → next row's
 * name, Shift+Tab backwards (the first name goes back to the header), Enter moves to the next row's name. `null`
 * closes the editor (after committing). `addAfter` asks for a new column after that column id (Enter on the last
 * row); the caller then edits the new column's name, and `target` stays the current cell.
 */
export function nextEntityTarget(
  element: EntityElement,
  target: EntityEditTarget,
  key: EntityEditKey,
): { target: EntityEditTarget; addAfter?: string } | null {
  const { columns } = element.properties;
  const nameOf = (index: number): EntityEditTarget | null => {
    const column = columns[index];
    return column ? { columnId: column.id, cell: 'name' } : null;
  };
  if (target === 'name') {
    if (key === 'ShiftTab') return null;
    const first = nameOf(0);
    return first ? { target: first } : null;
  }
  const index = columns.findIndex((c) => c.id === target.columnId);
  if (index < 0) return null;
  switch (key) {
    case 'Tab': {
      if (target.cell === 'name') return { target: { columnId: target.columnId, cell: 'type' } };
      const next = nameOf(index + 1);
      return next ? { target: next } : null;
    }
    case 'ShiftTab': {
      if (target.cell === 'type') return { target: { columnId: target.columnId, cell: 'name' } };
      const previous = columns[index - 1];
      return { target: previous ? { columnId: previous.id, cell: 'type' } : 'name' };
    }
    case 'Enter': {
      const next = nameOf(index + 1);
      return next ? { target: next } : { target, addAfter: target.columnId };
    }
  }
}

/** Backspace in an empty name deletes the column, but only when its type is empty too. */
export function shouldDeleteOnBackspace(column: EntityColumn): boolean {
  return column.name === '' && column.type === '';
}
