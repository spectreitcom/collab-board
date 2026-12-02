import { create } from 'zustand';

export type SidePanelTab = 'format' | 'markers' | 'notes';
/** Content editors shown as popovers over the panel. */
export type SidePanelPopover = 'labels' | 'hyperlink';

/** `localStorage` key of the panel's open state (per browser, not per map). */
export const SIDE_PANEL_STORAGE_KEY = 'board.mindmap.sidePanel';

interface SidePanelState {
  open: boolean;
  tab: SidePanelTab;
  popover: SidePanelPopover | null;
  /** Bumped when the note is opened by its icon or shortcut: the note field is created again… */
  noteFocus: number;
  /** …and takes the focus once (`consumeNoteFocus`). */
  noteFocusPending: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
  setTab: (tab: SidePanelTab) => void;
  /** Opens the panel on the Notes tab and focuses the note. */
  openNote: () => void;
  /** Opens the panel with a popover editor. */
  openPopover: (popover: SidePanelPopover) => void;
  closePopover: () => void;
  consumeNoteFocus: () => void;
}

function readOpen(): boolean {
  try {
    return (
      typeof localStorage !== 'undefined' && localStorage.getItem(SIDE_PANEL_STORAGE_KEY) === 'open'
    );
  } catch {
    return false;
  }
}

function writeOpen(open: boolean): void {
  try {
    localStorage.setItem(SIDE_PANEL_STORAGE_KEY, open ? 'open' : 'closed');
  } catch {
    // Storage unavailable (private mode, quota): the panel state lives for this page only.
  }
}

/** State of the editor's right panel (spec "Right panel (toggle)"): view state, never part of the document. */
export const useSidePanelStore = create<SidePanelState>()((set, get) => {
  const setOpen = (open: boolean) => {
    writeOpen(open);
    set(open ? { open } : { open, popover: null });
  };
  return {
    open: readOpen(),
    tab: 'format',
    popover: null,
    noteFocus: 0,
    noteFocusPending: false,
    setOpen,
    toggle: () => setOpen(!get().open),
    setTab: (tab) => set({ tab }),
    openNote: () => {
      setOpen(true);
      set((state) => ({
        tab: 'notes',
        popover: null,
        noteFocus: state.noteFocus + 1,
        noteFocusPending: true,
      }));
    },
    openPopover: (popover) => {
      setOpen(true);
      set({ popover });
    },
    closePopover: () => set({ popover: null }),
    consumeNoteFocus: () => set({ noteFocusPending: false }),
  };
});
