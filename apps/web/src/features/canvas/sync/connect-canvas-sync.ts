import type { CanvasSnapshot } from '@board/contracts';

import { canvasApi } from '~/services/api-client';

import { setCanvasChangeListener, useCanvasStore } from '../stores';
import { useSyncStore } from '../stores/sync-store';
import { CanvasSync } from './canvas-sync';

/**
 * Connects the editor model to the server: local changes are saved automatically; closing the tab with unsaved
 * changes asks for confirmation. The returned disconnect sends what is left — call it before the editor stores are
 * reset. The canvas store must have been started with the same snapshot.
 */
export function connectCanvasSync(boardId: string, snapshot: CanvasSnapshot): () => void {
  const store = useCanvasStore.getState;
  const status = useSyncStore.getState();
  status.reset();
  status.setRevision(snapshot.revision);
  const sync = new CanvasSync({
    boardId,
    clientId: crypto.randomUUID(),
    revision: snapshot.revision,
    confirmed: snapshot.elements,
    api: canvasApi,
    elements: () => store().elements,
    applyAuthoritative: (elements, removed) => store().applyAuthoritative(elements, removed),
    acknowledge: (elements) => store().acknowledge(elements),
    onStatus: (next, message) => useSyncStore.getState().setStatus(next, message),
    onRevision: (revision) => useSyncStore.getState().setRevision(revision),
  });
  setCanvasChangeListener((ids) => sync.markChanged(ids));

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

  return () => {
    window.removeEventListener('beforeunload', beforeUnload);
    document.removeEventListener('visibilitychange', onHidden);
    setCanvasChangeListener(null);
    void sync.dispose();
  };
}
