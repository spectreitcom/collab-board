import { create } from 'zustand';

export interface MediaTask {
  id: string;
  label: string;
  status: 'running' | 'error';
  message?: string;
}

interface MediaState {
  /** Uploads and link previews in progress (and failures until dismissed). */
  tasks: MediaTask[];
  /** Link card whose video plays in place. */
  playingId: string | null;
  start: (label: string) => string;
  finish: (id: string) => void;
  fail: (id: string, message: string) => void;
  dismiss: (id: string) => void;
  play: (elementId: string) => void;
  stop: () => void;
  reset: () => void;
}

export const useMediaStore = create<MediaState>()((set, get) => ({
  tasks: [],
  playingId: null,
  start: (label) => {
    const id = crypto.randomUUID();
    set({ tasks: [...get().tasks, { id, label, status: 'running' }] });
    return id;
  },
  finish: (id) => set({ tasks: get().tasks.filter((t) => t.id !== id) }),
  fail: (id, message) =>
    set({
      tasks: get().tasks.map((t) => (t.id === id ? { ...t, status: 'error', message } : t)),
    }),
  dismiss: (id) => set({ tasks: get().tasks.filter((t) => t.id !== id) }),
  play: (playingId) => set({ playingId }),
  stop: () => {
    if (get().playingId) set({ playingId: null });
  },
  reset: () => set({ tasks: [], playingId: null }),
}));
