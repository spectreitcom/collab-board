import type { SaveMindMapViewStateRequest } from '@board/contracts';
import { useEffect } from 'react';

import { mindMapsApi } from '~/services/api-client';

import { useMindMapStore } from '../stores/mindmap-store';

/** Folding is saved this long after the last fold or unfold. */
export const VIEW_STATE_DEBOUNCE_MS = 1_000;

type SaveViewState = (boardId: string, state: SaveMindMapViewStateRequest) => Promise<void>;

/**
 * Saves the user's folded topics (per-user view state, `PUT /view`) a second after they last changed, and once more
 * when the editor closes with a change still pending. Folding is not an operation: a failed save only loses the fold.
 */
export function useViewState(
  boardId: string,
  save: SaveViewState = (id, state) => mindMapsApi.saveViewState(id, state),
): void {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const send = () => {
      timer = null;
      const collapsed = [...useMindMapStore.getState().collapsed];
      void save(boardId, { collapsed }).catch(() => undefined);
    };
    const unsubscribe = useMindMapStore.subscribe((state, previous) => {
      // Starting or resetting the editor replaces the set; only the user's folding is saved.
      if (state.collapsed === previous.collapsed || !state.session || !previous.session) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(send, VIEW_STATE_DEBOUNCE_MS);
    });
    return () => {
      unsubscribe();
      if (timer) {
        clearTimeout(timer);
        send();
      }
    };
    // `save` is a dependency-free function; re-subscribing on each render would drop the pending timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardId]);
}
