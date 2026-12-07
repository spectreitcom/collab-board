import type { CommentThread, CommentThreadList } from '@board/contracts';
import type { QueryClient } from '@tanstack/react-query';

import { commentKeys } from './queries';

/**
 * Puts a thread into its board's cached list. Events may arrive out of order: a thread older than the cached one is
 * ignored. A list that was never loaded stays untouched (it is fetched in full when needed).
 */
export function upsertThread(qc: QueryClient, thread: CommentThread): void {
  qc.setQueryData<CommentThreadList>(commentKeys.board(thread.boardId), (data) => {
    if (!data) return data;
    const index = data.items.findIndex((item) => item.id === thread.id);
    if (index === -1) return { ...data, items: [...data.items, thread] };
    const cached = data.items[index];
    if (cached && cached.version > thread.version) return data;
    return { ...data, items: data.items.map((item, i) => (i === index ? thread : item)) };
  });
}

export function removeThread(qc: QueryClient, boardId: string, threadId: string): void {
  qc.setQueryData<CommentThreadList>(
    commentKeys.board(boardId),
    (data) => data && { ...data, items: data.items.filter((item) => item.id !== threadId) },
  );
}
