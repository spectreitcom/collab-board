import { create } from 'zustand';

/**
 * Save state of the board content (shown in the editor header).
 * - `saved`: everything is committed; `saving`: changes are waiting or being sent;
 * - `retrying`: the API is unreachable, the same operations are re-sent with their original ids;
 * - `error`: changes were rejected and reverted (or the sync gave up) — `message` says why.
 */
export type SyncStatus = 'saved' | 'saving' | 'retrying' | 'error';

interface SyncState {
  status: SyncStatus;
  message: string | null;
  /** Revision of the last committed batch (decimal string). */
  revision: string | null;
  setStatus: (status: SyncStatus, message?: string | null) => void;
  setRevision: (revision: string) => void;
  reset: () => void;
}

export const useSyncStore = create<SyncState>()((set) => ({
  status: 'saved',
  message: null,
  revision: null,
  setStatus: (status, message = null) => set({ status, message }),
  setRevision: (revision) => set({ revision }),
  reset: () => set({ status: 'saved', message: null, revision: null }),
}));
