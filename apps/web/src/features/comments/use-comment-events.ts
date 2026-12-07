import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { subscribeBoardSession } from '../collaboration/realtime/board-session';
import { removeThread, upsertThread } from './cache';
import { commentKeys } from './queries';

/**
 * Keeps the board's comment threads live: applies upsert/delete events from the board session and refetches the list
 * after the socket reconnected (events may have been missed). Effects never run during SSR.
 */
export function useCommentEvents(boardId: string): void {
  const qc = useQueryClient();
  useEffect(
    () =>
      subscribeBoardSession({
        onThreadUpserted: ({ thread }) => {
          if (thread.boardId === boardId) upsertThread(qc, thread);
        },
        onThreadDeleted: (event) => {
          if (event.boardId === boardId) removeThread(qc, boardId, event.threadId);
        },
        onReconnected: () => void qc.invalidateQueries({ queryKey: commentKeys.board(boardId) }),
      }),
    [qc, boardId],
  );
}
