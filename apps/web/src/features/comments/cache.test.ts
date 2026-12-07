import type { CommentThread, CommentThreadList } from '@board/contracts';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import { removeThread, upsertThread } from './cache';
import { commentKeys } from './queries';

const USER = { id: 'u', displayName: 'Ann' };
const make = (id: string, version: number, boardId = 'b'): CommentThread => ({
  id,
  boardId,
  elementId: null,
  x: 0,
  y: 0,
  detachedX: null,
  detachedY: null,
  status: 'OPEN',
  createdBy: USER,
  createdAt: '2026-12-07T10:00:00.000Z',
  resolvedAt: null,
  resolvedBy: null,
  version,
  comments: [],
});

function setup(items: CommentThread[]) {
  const qc = new QueryClient();
  qc.setQueryData<CommentThreadList>(commentKeys.board('b'), { items });
  const read = () => qc.getQueryData<CommentThreadList>(commentKeys.board('b'))?.items;
  return { qc, read };
}

describe('upsertThread', () => {
  it('replaces a thread with a newer or equal version', () => {
    const { qc, read } = setup([make('t1', 1)]);
    upsertThread(qc, make('t1', 2));
    expect(read()?.[0]?.version).toBe(2);
    upsertThread(qc, { ...make('t1', 2), x: 9 });
    expect(read()?.[0]?.x).toBe(9);
  });
  it('ignores an older version', () => {
    const { qc, read } = setup([make('t1', 3)]);
    upsertThread(qc, make('t1', 2));
    expect(read()?.[0]?.version).toBe(3);
  });
  it('appends an unknown thread', () => {
    const { qc, read } = setup([make('t1', 1)]);
    upsertThread(qc, make('t2', 1));
    expect(read()?.map((t) => t.id)).toEqual(['t1', 't2']);
  });
  it('does not create a list that was never loaded', () => {
    const qc = new QueryClient();
    upsertThread(qc, make('t1', 1));
    expect(qc.getQueryData(commentKeys.board('b'))).toBeUndefined();
  });
});

describe('removeThread', () => {
  it('drops the thread', () => {
    const { qc, read } = setup([make('t1', 1), make('t2', 1)]);
    removeThread(qc, 'b', 't1');
    expect(read()?.map((t) => t.id)).toEqual(['t2']);
  });
});
