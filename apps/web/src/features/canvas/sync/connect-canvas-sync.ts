import type { CanvasSnapshot } from '@board/contracts';

import { useSyncStore } from '~/lib/sync/sync-store';

import { subscribeCanvasChanges, useCanvasStore, useSelectionStore } from '../stores';
import { CanvasSync, type CanvasSyncOptions } from './canvas-sync';

export interface CanvasSyncConnection {
  sync: CanvasSync;
  /** Sends what is left — call it before the editor stores are reset. */
  disconnect: () => void;
}

/**
 * Connects the editor model to the server: local changes are saved automatically through `transport`; closing the tab
 * with unsaved changes asks for confirmation. The canvas store must have been started with the same snapshot.
 */
export function connectCanvasSync(
  boardId: string,
  snapshot: CanvasSnapshot,
  clientId: string,
  transport: CanvasSyncOptions['api'],
): CanvasSyncConnection {
  const store = useCanvasStore.getState;
  const status = useSyncStore.getState();
  status.reset();
  status.setRevision(snapshot.revision);
  const sync = new CanvasSync({
    boardId,
    clientId,
    revision: snapshot.revision,
    confirmed: snapshot.elements,
    api: transport,
    elements: () => store().elements,
    applyAuthoritative: (elements, removed) => {
      store().applyAuthoritative(elements, removed);
      // Elements removed by others (or reverted creations) cannot stay selected.
      if (removed.length > 0)
        useSelectionStore.getState().retain(new Set(Object.keys(store().elements)));
    },
    acknowledge: (elements) => store().acknowledge(elements),
    onStatus: (next, message) => useSyncStore.getState().setStatus(next, message),
    onRevision: (revision) => useSyncStore.getState().setRevision(revision),
  });
  const unsubscribe = subscribeCanvasChanges(({ ids }) => sync.markChanged(ids));

  const beforeUnload = (event: BeforeUnloadEvent) => {
    if (!sync.unsaved) return;
    void sync.flush();
    event.preventDefault();
  };
  const onHidden = () => {
    if (document.visibilityState === 'hidden') void sync.flush();
  };
  window.addEventListener('beforeunload', beforeUnload);
  document.addEventListener('visibilitychange', onHidden);

  return {
    sync,
    disconnect: () => {
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('visibilitychange', onHidden);
      unsubscribe();
      void sync.dispose();
    },
  };
}
