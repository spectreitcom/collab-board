import { create } from 'zustand';

interface ShortcutHelpState {
  /** The keyboard shortcuts dialog is open (`?`). */
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
}

export const useShortcutHelpStore = create<ShortcutHelpState>()((set, get) => ({
  open: false,
  setOpen: (open) => set({ open }),
  toggle: () => set({ open: !get().open }),
}));
