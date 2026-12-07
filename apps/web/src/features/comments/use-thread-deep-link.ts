import { ApiError } from '@board/api-client';
import type { CommentThread } from '@board/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useRef } from 'react';

import { commentsApi } from '~/services/api-client';

import { upsertThread } from './cache';
import { useCommentComposerStore } from './composer-store';
import { focusThread } from './focus-thread';
import { commentThreadsQuery } from './queries';

export const THREAD_GONE = 'This comment thread no longer exists';

/**
 * Opens the thread of a notification link (`/boards/:id?thread=<id>`) once the board's threads are loaded: pans to its
 * pin and opens its popover (resolved threads too — the popover does not need a visible pin). A thread missing from
 * the list is fetched; when it does not exist (or belongs to another board) a notice says so. `onHandled` runs once
 * per link, after which the caller removes the parameter.
 */
export function useThreadDeepLink(
  boardId: string,
  threadId: string | undefined,
  onHandled: () => void,
): void {
  const qc = useQueryClient();
  const threads = useQuery(commentThreadsQuery(boardId));
  const handled = useRef<string | null>(null);
  const done = useEffectEvent(onHandled);
  const items = threads.data?.items;
  const failed = threads.isError;
  // A fetch outliving the editor must not touch the stores or the URL of the next page.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!threadId) {
      handled.current = null;
      return;
    }
    if (handled.current === threadId) return;
    // The panel shows a list that failed to load; without the list a popover cannot open.
    if (failed) {
      handled.current = threadId;
      done();
      return;
    }
    if (!items) return;
    handled.current = threadId;
    const known = items.find((thread) => thread.id === threadId);
    if (known) {
      focusThread(known);
      done();
      return;
    }
    const notice = (text: string) => useCommentComposerStore.getState().showNotice(text);
    const open = (thread: CommentThread) => {
      if (thread.boardId !== boardId) {
        notice(THREAD_GONE);
        return;
      }
      upsertThread(qc, thread);
      focusThread(thread);
    };
    commentsApi.get(threadId).then(
      (thread) => {
        if (!mounted.current) return;
        open(thread);
        done();
      },
      (error: unknown) => {
        if (!mounted.current) return;
        notice(
          error instanceof ApiError && error.status === 404
            ? THREAD_GONE
            : 'The comment thread could not be opened.',
        );
        done();
      },
    );
  }, [boardId, threadId, items, failed, qc]);
}
