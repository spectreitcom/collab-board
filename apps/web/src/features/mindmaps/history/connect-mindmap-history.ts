import { create } from 'zustand';

import { subscribeMindMapChanges, useMindMapStore } from '../stores/mindmap-store';
import { type HistoryResult, MindMapHistory, storeHistoryTarget } from './mindmap-history';

interface MindMapHistoryState {
  canUndo: boolean;
  canRedo: boolean;
  /** Why the last undo/redo (or a paste) could not be applied (cleared after a few seconds). */
  notice: string | null;
  set: (state: Partial<Omit<MindMapHistoryState, 'set'>>) => void;
}

export const useMindMapHistoryStore = create<MindMapHistoryState>()((set) => ({
  canUndo: false,
  canRedo: false,
  notice: null,
  set: (state) => set(state),
}));

const NOTICE_MS = 5_000;
let active: MindMapHistory | null = null;
let noticeTimer: ReturnType<typeof setTimeout> | null = null;

function publish(): void {
  useMindMapHistoryStore.getState().set({
    canUndo: active?.canUndo ?? false,
    canRedo: active?.canRedo ?? false,
  });
}

/**
 * Records this user's mind map changes (every change the store reports is one step) for the editor's lifetime, as
 * the canvas `connectHistory` does. Returns the disconnect function.
 */
export function connectMindMapHistory(): () => void {
  const history = new MindMapHistory(storeHistoryTarget());
  active = history;
  const unsubscribe = subscribeMindMapChanges(
    ({ ids, previous, settingsPrevious, selectionPrevious, structure }) => {
      history.record(ids, previous, {
        ...(settingsPrevious ? { settingsPrevious } : {}),
        selectionPrevious,
        ...(structure ? { structure } : {}),
      });
      publish();
    },
  );
  publish();
  return () => {
    unsubscribe();
    if (active === history) active = null;
    if (noticeTimer) clearTimeout(noticeTimer);
    useMindMapHistoryStore.getState().set({ canUndo: false, canRedo: false, notice: null });
  };
}

/** Shows a short notice over the map (the undo/redo notice line), cleared after a few seconds. */
export function showMindMapNotice(notice: string): void {
  if (noticeTimer) clearTimeout(noticeTimer);
  useMindMapHistoryStore.getState().set({ notice });
  noticeTimer = setTimeout(
    () => useMindMapHistoryStore.getState().set({ notice: null }),
    NOTICE_MS,
  );
}

function run(direction: 'undo' | 'redo'): HistoryResult {
  if (!active || !useMindMapStore.getState().session?.canEdit) return 'empty';
  const result = direction === 'undo' ? active.undo() : active.redo();
  publish();
  if (noticeTimer) clearTimeout(noticeTimer);
  useMindMapHistoryStore.getState().set({
    notice:
      result === 'blocked'
        ? `Can't ${direction}: someone else changed these topics in the meantime.`
        : null,
  });
  if (result === 'blocked') {
    noticeTimer = setTimeout(
      () => useMindMapHistoryStore.getState().set({ notice: null }),
      NOTICE_MS,
    );
  }
  return result;
}

export const undoMindMap = (): HistoryResult => run('undo');
export const redoMindMap = (): HistoryResult => run('redo');
