import type { CommentThread, CommentThreadList } from '@board/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { BoardSessionListener } from '../collaboration/realtime/board-session';
import { commentKeys } from './queries';
import { useCommentEvents } from './use-comment-events';

let listener: BoardSessionListener | undefined;
vi.mock('../collaboration/realtime/board-session', () => ({
  subscribeBoardSession: (l: BoardSessionListener) => {
    listener = l;
    return () => {
      listener = undefined;
    };
  },
}));

const thread = (id: string, boardId: string, version = 1): CommentThread => ({
  id,
  boardId,
  elementId: null,
  x: 0,
  y: 0,
  detachedX: null,
  detachedY: null,
  status: 'OPEN',
  createdBy: { id: 'u', displayName: 'Ann' },
  createdAt: '2026-12-07T10:00:00.000Z',
  resolvedAt: null,
  resolvedBy: null,
  version,
  comments: [],
});

describe('useCommentEvents', () => {
  let qc: QueryClient;
  const read = () =>
    qc.getQueryData<CommentThreadList>(commentKeys.board('b'))?.items.map((t) => t.id);
  beforeEach(() => {
    listener = undefined;
    qc = new QueryClient();
    qc.setQueryData<CommentThreadList>(commentKeys.board('b'), { items: [thread('t1', 'b')] });
    renderHook(() => useCommentEvents('b'), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={qc}>{children}</QueryClientProvider>
      ),
    });
  });

  it('applies upserts and deletes of its board only', () => {
    listener?.onThreadUpserted?.({ thread: thread('t2', 'b') });
    listener?.onThreadUpserted?.({ thread: thread('t3', 'other') });
    expect(read()).toEqual(['t1', 't2']);
    listener?.onThreadDeleted?.({ boardId: 'other', threadId: 't1' });
    expect(read()).toEqual(['t1', 't2']);
    listener?.onThreadDeleted?.({ boardId: 'b', threadId: 't1' });
    expect(read()).toEqual(['t2']);
  });

  it('invalidates the list on reconnect', () => {
    listener?.onReconnected?.();
    expect(qc.getQueryState(commentKeys.board('b'))?.isInvalidated).toBe(true);
  });
});
