import { create } from 'zustand';

/** Where a new thread goes: an offset from the element's x, y when attached, board coordinates otherwise. */
export interface CommentAnchor {
  elementId: string | null;
  x: number;
  y: number;
}

/** The comments panel's filter. Open threads always have pins; resolved ones only while the filter includes them. */
export type ThreadFilter = 'OPEN' | 'RESOLVED' | 'ALL';

export const NOTICE_DURATION_MS = 5_000;

/** Notices about a thread that cannot be shown (notification links, threads deleted elsewhere). */
export const THREAD_GONE = 'This comment thread no longer exists';
export const THREAD_OPEN_FAILED = 'The comment thread could not be opened.';

/**
 * The editor's comments UI state: the composer of a new thread, the open thread popover (only one of the two at a
 * time), the comments panel and a short notice about a failed action.
 */
interface CommentComposerState {
  /** The open composer's anchor; null while no new thread is being written. */
  anchor: CommentAnchor | null;
  /** Increases with every `open`, so a new composer starts empty while `moveTo` keeps the draft. */
  draftId: number;
  /** The thread whose popover is open. */
  openThreadId: string | null;
  panelOpen: boolean;
  filter: ThreadFilter;
  notice: string | null;
  /** Unsent replies by thread id: closing a popover (Escape, a press outside) keeps the draft for the next open. */
  replyDrafts: Readonly<Record<string, string>>;
  open: (anchor: CommentAnchor) => void;
  /** Re-anchors the open composer (its element was deleted) without discarding the draft. */
  moveTo: (anchor: CommentAnchor) => void;
  close: () => void;
  openThread: (threadId: string) => void;
  closeThread: () => void;
  setPanelOpen: (open: boolean) => void;
  setFilter: (filter: ThreadFilter) => void;
  /** Stores a thread's reply draft; an empty one is dropped. */
  setReplyDraft: (threadId: string, body: string) => void;
  /** Shows a notice for a few seconds. */
  showNotice: (notice: string) => void;
  /** Back to the initial state (the editor unmounts). */
  reset: () => void;
}

let noticeTimer: ReturnType<typeof setTimeout> | null = null;

export const useCommentComposerStore = create<CommentComposerState>()((set) => ({
  anchor: null,
  draftId: 0,
  openThreadId: null,
  panelOpen: false,
  filter: 'OPEN',
  notice: null,
  replyDrafts: {},
  open: (anchor) => set((state) => ({ anchor, draftId: state.draftId + 1, openThreadId: null })),
  moveTo: (anchor) => set((state) => (state.anchor ? { anchor } : state)),
  close: () => set({ anchor: null }),
  openThread: (openThreadId) => set({ openThreadId, anchor: null }),
  closeThread: () => set({ openThreadId: null }),
  setPanelOpen: (panelOpen) => set({ panelOpen }),
  setFilter: (filter) => set({ filter }),
  setReplyDraft: (threadId, body) =>
    set((state) => {
      const { [threadId]: _previous, ...rest } = state.replyDrafts;
      return { replyDrafts: body ? { ...rest, [threadId]: body } : rest };
    }),
  showNotice: (notice) => {
    if (noticeTimer) clearTimeout(noticeTimer);
    set({ notice });
    noticeTimer = setTimeout(() => {
      noticeTimer = null;
      set({ notice: null });
    }, NOTICE_DURATION_MS);
  },
  reset: () => {
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = null;
    set({
      anchor: null,
      openThreadId: null,
      panelOpen: false,
      filter: 'OPEN',
      notice: null,
      replyDrafts: {},
    });
  },
}));
