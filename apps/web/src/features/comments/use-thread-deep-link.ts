import { ApiError } from '@board/api-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useRef } from 'react';

import { commentsApi } from '~/services/api-client';

import { upsertThread } from './cache';
import { THREAD_GONE, THREAD_OPEN_FAILED, useCommentComposerStore } from './composer-store';
import { focusThread } from './focus-thread';
import { commentThreadsQuery } from './queries';

/**
 * Opens the thread of a notification link (`/boards/:id?thread=<id>`) once the board's threads are loaded: pans to its
 * pin and opens its popover (resolved threads too — the popover does not need a visible pin). A thread missing from
 * the list is fetched; when it does not exist (or belongs to another board) a notice says so. `onHandled` runs once
 * per link, after which the caller removes the parameter.
 *
 * Idempotent across remounts (StrictMode, or the editor remounting with the parameter still in the URL): the editor
 * clears its stores on unmount, so a remount opens the thread again.
 */
export function useThreadDeepLink(
  boardId: string,
  threadId: string | undefined,
  onHandled: () => void,
): void {
  const qc = useQueryClient();
  const threads = useQuery(commentThreadsQuery(boardId));
  // The link handled (or being fetched) by the current mount.
  const handled = useRef<string | null>(null);
  const done = useEffectEvent(onHandled);
  const items = threads.data?.items;
  const failed = threads.isError;

  useEffect(
    () => () => {
      handled.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!threadId) {
      handled.current = null;
      return;
    }
    if (handled.current === threadId) return;
    const notice = (text: string) => useCommentComposerStore.getState().showNotice(text);
    // Without the list a popover cannot open (the panel shows the load error).
    if (failed) {
      handled.current = threadId;
      notice(THREAD_OPEN_FAILED);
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
    // Dropped when the link changes, the list changes or the editor unmounts before the answer; a re-run fetches again.
    let current = true;
    let settled = false;
    commentsApi.get(threadId).then(
      (thread) => {
        if (!current) return;
        settled = true;
        if (thread.boardId === boardId) {
          upsertThread(qc, thread);
          focusThread(thread);
        } else {
          notice(THREAD_GONE);
        }
        done();
      },
      (error: unknown) => {
        if (!current) return;
        settled = true;
        notice(
          error instanceof ApiError && error.status === 404 ? THREAD_GONE : THREAD_OPEN_FAILED,
        );
        done();
      },
    );
    return () => {
      current = false;
      if (!settled && handled.current === threadId) handled.current = null;
    };
  }, [boardId, threadId, items, failed, qc]);
}
