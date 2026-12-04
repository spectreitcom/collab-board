import { create } from 'zustand';

import { subscribeCanvasChanges, useCanvasStore } from '../stores';
import { type HistoryResult, UndoHistory } from './undo-history';

interface HistoryState {
  canUndo: boolean;
  canRedo: boolean;
  /** Why the last undo/redo could not be applied (cleared after a few seconds). */
  notice: string | null;
  set: (state: Partial<Omit<HistoryState, 'set'>>) => void;
}

export const useHistoryStore = create<HistoryState>()((set) => ({
  canUndo: false,
  canRedo: false,
  notice: null,
  set: (state) => set(state),
}));

let active: UndoHistory | null = null;
let noticeTimer: ReturnType<typeof setTimeout> | null = null;

function publish(): void {
  useHistoryStore.getState().set({
    canUndo: active?.canUndo ?? false,
    canRedo: active?.canRedo ?? false,
  });
}

/** Starts recording this user's changes for the editor's lifetime. */
export function connectHistory(): () => void {
  const history = new UndoHistory({
    elements: () => useCanvasStore.getState().elements,
    restore: (states) => useCanvasStore.getState().restoreStates(states),
  });
  active = history;
  const unsubscribe = subscribeCanvasChanges(({ ids, previous }) => {
    history.record(ids, previous);
    publish();
  });
  publish();
  return () => {
    unsubscribe();
    if (active === history) active = null;
    if (noticeTimer) clearTimeout(noticeTimer);
    useHistoryStore.getState().set({ canUndo: false, canRedo: false, notice: null });
  };
}

function run(direction: 'undo' | 'redo'): HistoryResult {
  if (!active || !useCanvasStore.getState().session?.canEdit) return 'empty';
  const result = direction === 'undo' ? active.undo() : active.redo();
  publish();
  if (noticeTimer) clearTimeout(noticeTimer);
  useHistoryStore.getState().set({
    notice:
      result === 'blocked'
        ? `Can't ${direction}: someone else changed these elements in the meantime.`
        : null,
  });
  if (result === 'blocked') {
    noticeTimer = setTimeout(() => useHistoryStore.getState().set({ notice: null }), 5_000);
  }
  return result;
}

export const undo = (): HistoryResult => run('undo');
export const redo = (): HistoryResult => run('redo');

/** Makes the change(s) made right after (and the one right before) a separate undo step, whatever the timing. */
export function breakUndoMerge(): void {
  active?.breakMerge();
}
