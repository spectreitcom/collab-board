import type { CanvasElement } from '@board/contracts';
import { beforeEach, describe, expect, it } from 'vitest';

import { createElement } from '../model/element-model';
import { UndoHistory } from './undo-history';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

function rect(x = 0): CanvasElement {
  return createElement(
    'RECTANGLE',
    { x, y: 0, width: 100, height: 50 },
    { boardId: BOARD, userId: USER, orderKey: 'a0', now: new Date('2026-12-02T10:00:00Z') },
  );
}

let model: Record<string, CanvasElement>;
let clock: number;
let history: UndoHistory;

/** Applies a local change to the model and records it, like the canvas store does. */
function change(states: Record<string, CanvasElement | null>) {
  const previous = { ...model };
  for (const [id, state] of Object.entries(states)) {
    if (state) model[id] = state;
    else delete model[id];
  }
  history.record(Object.keys(states), previous);
}

describe('UndoHistory', () => {
  beforeEach(() => {
    model = {};
    clock = 0;
    history = new UndoHistory(
      {
        elements: () => model,
        restore: (states) => {
          const previous = { ...model };
          for (const [id, state] of states) {
            if (state) model[id] = state;
            else delete model[id];
          }
          // The store reports restores as local changes too: they must not be recorded.
          history.record([...states.keys()], previous);
        },
      },
      () => clock,
    );
  });

  it('undoes and redoes creation, edits and deletion', () => {
    const a = rect();
    change({ [a.id]: a });
    clock = 5_000;
    change({ [a.id]: { ...a, x: 40 } });
    clock = 10_000;
    change({ [a.id]: null });

    expect(history.undo()).toBe('applied');
    expect(model[a.id]).toMatchObject({ x: 40 });
    expect(history.undo()).toBe('applied');
    expect(model[a.id]).toMatchObject({ x: 0 });
    expect(history.undo()).toBe('applied');
    expect(model[a.id]).toBeUndefined();
    expect(history.undo()).toBe('empty');

    expect(history.redo()).toBe('applied');
    expect(history.redo()).toBe('applied');
    expect(model[a.id]).toMatchObject({ x: 40 });
    // A new change clears the redo stack.
    change({ [a.id]: { ...model[a.id]!, x: 70 } });
    expect(history.canRedo).toBe(false);
  });

  it('breakMerge keeps the next quick change out of the previous step', () => {
    const a = rect();
    change({ [a.id]: a });
    clock = 5_000;
    change({ [a.id]: { ...a, x: 10 } });
    history.breakMerge();
    clock = 5_100;
    change({ [a.id]: { ...a, x: 20 } });
    // And a following quick change does not merge into a step that was closed after it.
    history.breakMerge();
    clock = 5_200;
    change({ [a.id]: { ...a, x: 30 } });

    history.undo();
    expect(model[a.id]).toMatchObject({ x: 20 });
    history.undo();
    expect(model[a.id]).toMatchObject({ x: 10 });
  });

  it('merges quick consecutive changes of the same elements into one step', () => {
    const a = rect();
    change({ [a.id]: a });
    clock = 5_000;
    for (const opacity of [0.9, 0.8, 0.7]) {
      clock += 100;
      change({ [a.id]: { ...model[a.id]!, opacity } });
    }
    history.undo();
    expect(model[a.id]!.opacity).toBe(1);
  });

  it('keeps a creation and a quick edit right after it as separate steps', () => {
    const a = rect();
    change({ [a.id]: a });
    clock = 200;
    change({ [a.id]: { ...a, x: 40 } });
    history.undo();
    expect(model[a.id]).toMatchObject({ x: 0 });
  });

  it('refuses to undo over a change made by someone else', () => {
    const a = rect();
    change({ [a.id]: a });
    clock = 5_000;
    change({ [a.id]: { ...a, x: 40 } });
    // A remote change (not recorded) moves it again.
    model[a.id] = { ...model[a.id]!, x: 99, version: 7 };
    expect(history.undo()).toBe('blocked');
    expect(model[a.id]!.x).toBe(99);
    expect(history.canUndo).toBe(true);
  });

  it('ignores server metadata and derived connector geometry', () => {
    const a = rect();
    change({ [a.id]: a });
    clock = 5_000;
    change({ [a.id]: { ...a, x: 40 } });
    model[a.id] = { ...model[a.id]!, version: 9, updatedAt: '2030-01-01T00:00:00.000Z' };
    expect(history.undo()).toBe('applied');
  });
});
