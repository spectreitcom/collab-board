import { create } from 'zustand';

import type { StructureSelection } from './mindmap-store';

/**
 * Interaction state of the structure tools (local to this editor, never saved or undone): the relationship tool and
 * the label / title editor of a relationship or boundary. Changes go through `model/structure-commands`.
 */
interface StructureToolState {
  /** The relationship tool is on, starting from this topic: the next click on a topic creates the relationship. */
  relationshipFrom: string | null;
  /** The relationship whose label, or the boundary whose title, is being edited. */
  editing: StructureSelection | null;
}

export const useStructureToolStore = create<StructureToolState>()(() => ({
  relationshipFrom: null,
  editing: null,
}));
