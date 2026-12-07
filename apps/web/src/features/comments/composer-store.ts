import { create } from 'zustand';

/** Where a new thread goes: an offset from the element's x, y when attached, board coordinates otherwise. */
export interface CommentAnchor {
  elementId: string | null;
  x: number;
  y: number;
}

interface CommentComposerState {
  /** The open composer's anchor; null while no new thread is being written. */
  anchor: CommentAnchor | null;
  /** Increases with every `open`, so a new composer starts empty while `moveTo` keeps the draft. */
  draftId: number;
  open: (anchor: CommentAnchor) => void;
  /** Re-anchors the open composer (its element was deleted) without discarding the draft. */
  moveTo: (anchor: CommentAnchor) => void;
  close: () => void;
}

export const useCommentComposerStore = create<CommentComposerState>()((set) => ({
  anchor: null,
  draftId: 0,
  open: (anchor) => set((state) => ({ anchor, draftId: state.draftId + 1 })),
  moveTo: (anchor) => set((state) => (state.anchor ? { anchor } : state)),
  close: () => set({ anchor: null }),
}));
