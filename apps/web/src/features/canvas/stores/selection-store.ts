import { create } from 'zustand';

interface SelectionState {
  /** Selected element ids in selection order. */
  selectedIds: string[];
  select: (ids: readonly string[]) => void;
  toggle: (id: string) => void;
  add: (ids: readonly string[]) => void;
  /** Drops ids that no longer exist (after deletes). */
  retain: (existing: ReadonlySet<string>) => void;
  clear: () => void;
}

export const useSelectionStore = create<SelectionState>()((set, get) => ({
  selectedIds: [],
  select: (ids) => set({ selectedIds: [...new Set(ids)] }),
  toggle: (id) => {
    const current = get().selectedIds;
    set({
      selectedIds: current.includes(id) ? current.filter((x) => x !== id) : [...current, id],
    });
  },
  add: (ids) => set({ selectedIds: [...new Set([...get().selectedIds, ...ids])] }),
  retain: (existing) => {
    const current = get().selectedIds;
    const next = current.filter((id) => existing.has(id));
    if (next.length !== current.length) set({ selectedIds: next });
  },
  clear: () => {
    if (get().selectedIds.length > 0) set({ selectedIds: [] });
  },
}));
