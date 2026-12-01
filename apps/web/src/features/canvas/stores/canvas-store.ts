import type {
  CanvasElement,
  ShapeProperties,
  StickyNoteProperties,
  TextProperties,
} from '@board/contracts';
import { sortByOrder } from '@board/canvas-engine';
import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';

import { normalizeBox } from '../model/element-model';

export interface EditorSession {
  boardId: string;
  userId: string;
  /** From the board's effective permissions (the API stays the authority). */
  canEdit: boolean;
}

export interface ElementPatch {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  rotation?: number;
  opacity?: number;
  locked?: boolean;
  visible?: boolean;
  /** Keys that do not exist on the element's properties are ignored. */
  properties?: Partial<StickyNoteProperties> | Partial<TextProperties> | Partial<ShapeProperties>;
}

interface CanvasState {
  session: EditorSession | null;
  /** Canvas elements indexed by id — the client-side editor model (spec section 22). */
  elements: Record<string, CanvasElement>;
  /** Element ids bottom to top (order key, then id); recomputed only when membership or order changes. */
  order: string[];
  start: (session: EditorSession, elements?: readonly CanvasElement[]) => void;
  setCanEdit: (canEdit: boolean) => void;
  add: (elements: readonly CanvasElement[]) => void;
  update: (patches: Readonly<Record<string, ElementPatch>>) => void;
  remove: (ids: readonly string[]) => void;
  setOrderKeys: (changes: ReadonlyMap<string, string>) => void;
  reset: () => void;
}

function orderOf(elements: Record<string, CanvasElement>): string[] {
  return sortByOrder(Object.values(elements)).map((e) => e.id);
}

/**
 * Local editor model. Phase 4 keeps it in memory only; from Phase 5 it is loaded from the canvas snapshot and
 * changes become board operations (versions are then assigned by the server).
 */
export const useCanvasStore = create<CanvasState>()(
  immer((set) => ({
    session: null,
    elements: {},
    order: [],

    start: (session, elements = []) =>
      set((state) => {
        state.session = session;
        state.elements = Object.fromEntries(elements.map((e) => [e.id, e]));
        state.order = orderOf(state.elements);
      }),

    setCanEdit: (canEdit) =>
      set((state) => {
        if (state.session) state.session.canEdit = canEdit;
      }),

    add: (elements) =>
      set((state) => {
        for (const element of elements) state.elements[element.id] = element;
        state.order = orderOf(state.elements);
      }),

    update: (patches) =>
      set((state) => {
        const now = new Date().toISOString();
        for (const [id, patch] of Object.entries(patches)) {
          const element = state.elements[id];
          if (!element) continue;
          const { properties, ...fields } = patch;
          const box = normalizeBox(element.type, {
            x: fields.x ?? element.x,
            y: fields.y ?? element.y,
            width: fields.width ?? element.width,
            height: fields.height ?? element.height,
            rotation: fields.rotation ?? element.rotation,
          });
          Object.assign(element, box);
          if (fields.opacity !== undefined)
            element.opacity = Math.min(Math.max(fields.opacity, 0), 1);
          if (fields.locked !== undefined) element.locked = fields.locked;
          if (fields.visible !== undefined) element.visible = fields.visible;
          if (properties) {
            const target = element.properties as Record<string, unknown>;
            for (const [key, value] of Object.entries(properties)) {
              if (key in target && value !== undefined) target[key] = value;
            }
          }
          element.updatedAt = now;
          if (state.session) element.updatedBy = state.session.userId;
        }
      }),

    remove: (ids) =>
      set((state) => {
        for (const id of ids) delete state.elements[id];
        state.order = orderOf(state.elements);
      }),

    setOrderKeys: (changes) =>
      set((state) => {
        for (const [id, orderKey] of changes) {
          const element = state.elements[id];
          if (element) element.orderKey = orderKey;
        }
        state.order = orderOf(state.elements);
      }),

    reset: () =>
      set((state) => {
        state.session = null;
        state.elements = {};
        state.order = [];
      }),
  })),
);
