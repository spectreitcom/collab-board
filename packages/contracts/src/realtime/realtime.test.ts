import { describe, expect, it } from 'vitest';

import {
  CursorMoveSchema,
  OperationSubmitAckSchema,
  SELECTION_MAX_IDS,
  SelectionUpdateSchema,
} from '../index.js';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';

describe('realtime contracts', () => {
  it('accepts cursor positions within the board and a hidden cursor', () => {
    expect(CursorMoveSchema.safeParse({ boardId: BOARD, x: 1.5, y: -2 }).success).toBe(true);
    expect(CursorMoveSchema.safeParse({ boardId: BOARD, x: null, y: null }).success).toBe(true);
    expect(CursorMoveSchema.safeParse({ boardId: BOARD, x: 5e6, y: 0 }).success).toBe(false);
    expect(CursorMoveSchema.safeParse({ boardId: BOARD, x: 1, y: 1, extra: 1 }).success).toBe(
      false,
    );
  });

  it('limits selections', () => {
    const ids = (n: number) => Array.from({ length: n }, () => BOARD);
    expect(
      SelectionUpdateSchema.safeParse({ boardId: BOARD, elementIds: ids(SELECTION_MAX_IDS) })
        .success,
    ).toBe(true);
    expect(
      SelectionUpdateSchema.safeParse({ boardId: BOARD, elementIds: ids(SELECTION_MAX_IDS + 1) })
        .success,
    ).toBe(false);
  });

  it('describes acknowledgements as success or an error with optional conflicts', () => {
    expect(
      OperationSubmitAckSchema.safeParse({
        ok: false,
        error: {
          code: 'VERSION_CONFLICT',
          message: 'Changed',
          conflicts: [{ elementId: BOARD, element: null }],
        },
      }).success,
    ).toBe(true);
    expect(OperationSubmitAckSchema.safeParse({ ok: true }).success).toBe(false);
  });
});
