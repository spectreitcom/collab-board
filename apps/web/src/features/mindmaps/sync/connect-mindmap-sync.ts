import type { MindMapSnapshot } from '@board/contracts';

import { useSyncStore } from '~/lib/sync/sync-store';
import { mindMapsApi } from '~/services/api-client';

import { subscribeMindMapChanges, useMindMapStore } from '../stores/mindmap-store';
import { MindMapSync, type MindMapSyncApi } from './mindmap-sync';
import { type MindMapQueue, OfflineQueue } from './offline-queue';

export interface MindMapSyncConnection {
  sync: MindMapSync;
  /** Sends what is left and stops — call it before the editor store is reset. */
  disconnect: () => void;
}

export interface ConnectMindMapSyncOptions {
  api?: MindMapSyncApi;
  queue?: MindMapQueue;
  /** A batch was rejected because of others' changes; `lostText` holds the user's dropped titles. */
  onConflict?: (message: string, lostText?: string) => void;
  /** The offline queue cannot be written: unsaved work lives only in this tab (shown until the editor closes). */
  onPersistFailure?: (message: string) => void;
}

/** Longest wait (ms) of a new editor for a disconnected one to release its queue locks. */
export const RELEASE_WAIT_MS = 5_000;

/**
 * Resolves when every disconnected editor has released its queue locks (or `RELEASE_WAIT_MS` passed for it). An
 * editor that unmounts right after mounting may still be adopting queues (holding their locks); the next editor waits
 * for it, so it can adopt them. A hanging request of one editor delays adoption at most by the bounded wait.
 */
let previousReleased: Promise<void> = Promise.resolve();

/** Resolves when the editors disconnected so far have released their queue locks (bounded wait; for tests). */
export function mindMapSyncReleased(): Promise<void> {
  return previousReleased;
}

function boundedWait(released: Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, RELEASE_WAIT_MS);
  });
  return Promise.race([released, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Connects the mind map store to the server: local changes are saved automatically (spec "Saving model in the
 * editor") and mirrored to the offline queue; queues left by earlier sessions of this user are adopted; others'
 * changes are pulled when the window becomes visible; closing the tab with unsaved changes asks for confirmation.
 * The store must have been started with the same snapshot. The save state is reported through `useSyncStore`.
 */
export function connectMindMapSync(
  boardId: string,
  snapshot: MindMapSnapshot,
  userId: string,
  options: ConnectMindMapSyncOptions = {},
): MindMapSyncConnection {
  const store = useMindMapStore.getState;
  const queue = options.queue ?? new OfflineQueue();
  const clientId = crypto.randomUUID();
  // This tab's queue is ours while the editor is open; other tabs never adopt it.
  queue.hold(clientId);
  const status = useSyncStore.getState();
  status.reset();
  status.setRevision(snapshot.revision);

  const sync = new MindMapSync({
    boardId,
    userId,
    clientId,
    revision: snapshot.revision,
    confirmed: snapshot,
    api: options.api ?? mindMapsApi,
    queue,
    topics: () => store().topics,
    structure: () => store(),
    settings: () => store().settings,
    applyAuthoritative: (topics, settings, structure) =>
      store().applyAuthoritative(topics, settings, structure),
    acknowledge: (topics, settings, structure) => store().acknowledge(topics, settings, structure),
    restoreLocal: (states, settings, structure) =>
      store().restoreStates(states, {
        ...(settings ? { settings } : {}),
        ...(structure ? { structure } : {}),
      }),
    onStatus: (next, message) => useSyncStore.getState().setStatus(next, message),
    onConflict: (message, lostText) => options.onConflict?.(message, lostText),
    onPersistFailure: (message) => options.onPersistFailure?.(message),
    onRevision: (revision) => useSyncStore.getState().setRevision(revision),
  });
  const unsubscribe = subscribeMindMapChanges(({ ids, settingsPrevious, structure }) =>
    sync.markChanged(ids, settingsPrevious !== undefined, structure?.ids),
  );

  let connected = true;
  // An editor closed just before may have committed after `snapshot` was loaded: its changes are pulled before
  // anything else, so the editor shows them and the next edits are based on their versions.
  void previousReleased
    .then(() => (connected ? sync.pull() : undefined))
    .then(() => (connected ? queue.adoptable(boardId, userId) : []))
    .then((entries) => (connected ? sync.adopt(entries) : undefined))
    .catch(() => undefined);

  const beforeUnload = (event: BeforeUnloadEvent) => {
    if (!sync.unsaved) return;
    void sync.flush();
    event.preventDefault();
  };
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') {
      void sync.persist();
      void sync.flush();
    } else {
      void sync.pull();
    }
  };
  // The last pending queue write is started while the page can still run code.
  const onPageHide = () => void sync.persist();
  window.addEventListener('beforeunload', beforeUnload);
  window.addEventListener('pagehide', onPageHide);
  document.addEventListener('visibilitychange', onVisibility);

  return {
    sync,
    disconnect: () => {
      connected = false;
      window.removeEventListener('beforeunload', beforeUnload);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
      unsubscribe();
      const released = sync
        .dispose()
        .catch(() => undefined)
        .finally(() => queue.close());
      previousReleased = Promise.all([previousReleased, boundedWait(released)]).then(
        () => undefined,
      );
    },
  };
}
