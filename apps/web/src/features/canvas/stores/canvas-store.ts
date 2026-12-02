import type { CanvasElement, ElementProperties } from '@board/contracts';
import { scaleFlatPoints, sortByOrder } from '@board/canvas-engine';
import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';

import { connectorGeometry, isAttachedTo } from '../model/connectors';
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
  properties?: Partial<ElementProperties>;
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
  /**
   * Applies server state that replaces the local one (conflicts, reverted batches): upserts `elements`, removes
   * `removedIds`. Not reported as a local change.
   */
  applyAuthoritative: (elements: readonly CanvasElement[], removedIds: readonly string[]) => void;
  /** Takes over server-assigned metadata (version, authors, timestamps) of committed elements. */
  acknowledge: (elements: readonly CanvasElement[]) => void;
  reset: () => void;
}

type ChangeListener = (ids: readonly string[]) => void;
let changeListener: ChangeListener | null = null;

/**
 * Local edits (add, update, remove, reorder) are reported to the listener — the canvas sync turns them into board
 * operations. Connector geometry that only follows other elements is derived, not reported.
 */
export function setCanvasChangeListener(listener: ChangeListener | null): void {
  changeListener = listener;
}

function changed(ids: readonly string[]): void {
  if (ids.length > 0) changeListener?.(ids);
}

function orderOf(elements: Record<string, CanvasElement>): string[] {
  return sortByOrder(Object.values(elements)).map((e) => e.id);
}

/**
 * Keeps connector geometry in sync: connectors attached to `changed` elements (or changed themselves) get their end
 * positions and bounding box recomputed.
 */
function syncConnectors(
  elements: Record<string, CanvasElement>,
  changed: ReadonlySet<string>,
): void {
  for (const element of Object.values(elements)) {
    if (element.type !== 'CONNECTOR') continue;
    if (!changed.has(element.id) && !isAttachedTo(element, changed)) continue;
    const { start, end, bounds } = connectorGeometry(element, elements);
    const { source, target } = element.properties;
    // Replaced rather than mutated: elements may be frozen objects shared with the server state (snapshot, sync).
    elements[element.id] = {
      ...element,
      ...bounds,
      properties: {
        ...element.properties,
        source: { ...source, x: start.x, y: start.y },
        target: { ...target, x: end.x, y: end.y },
      },
    };
  }
}

/**
 * Local editor model (spec 22): loaded from the canvas snapshot; local changes are reported to the canvas sync, which
 * persists them as board operations (versions are assigned by the server).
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
        // Stored connector positions are only the last known ones: derive them from the loaded elements.
        syncConnectors(state.elements, new Set(Object.keys(state.elements)));
        state.order = orderOf(state.elements);
      }),

    setCanEdit: (canEdit) =>
      set((state) => {
        if (state.session) state.session.canEdit = canEdit;
      }),

    add: (elements) => {
      set((state) => {
        for (const element of elements) state.elements[element.id] = element;
        syncConnectors(state.elements, new Set(elements.map((e) => e.id)));
        state.order = orderOf(state.elements);
      });
      changed(elements.map((e) => e.id));
    },

    update: (patches) => {
      const updated: string[] = [];
      set((state) => {
        const now = new Date().toISOString();
        for (const [id, patch] of Object.entries(patches)) {
          const element = state.elements[id];
          if (!element) continue;
          const { properties, ...fields } = patch;
          const previous = { width: element.width, height: element.height };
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
          // Strokes scale with their box (resize handles, size fields).
          if (
            element.type === 'FREEHAND' &&
            !(properties && 'points' in properties) &&
            (box.width !== previous.width || box.height !== previous.height)
          ) {
            element.properties.points = scaleFlatPoints(
              element.properties.points,
              box.width / previous.width,
              box.height / previous.height,
            );
          }
          element.updatedAt = now;
          if (state.session) element.updatedBy = state.session.userId;
          updated.push(id);
        }
        syncConnectors(state.elements, new Set(Object.keys(patches)));
      });
      changed(updated);
    },

    /** Deleting an element also deletes its connectors (explicit cascade policy, spec 10.13). */
    remove: (ids) => {
      const removed = new Set<string>();
      set((state) => {
        for (const id of ids) if (state.elements[id]) removed.add(id);
        for (const element of Object.values(state.elements)) {
          if (element.type === 'CONNECTOR' && isAttachedTo(element, removed))
            removed.add(element.id);
        }
        for (const id of removed) delete state.elements[id];
        state.order = orderOf(state.elements);
      });
      changed([...removed]);
    },

    setOrderKeys: (changes) => {
      const reordered: string[] = [];
      set((state) => {
        for (const [id, orderKey] of changes) {
          const element = state.elements[id];
          if (!element) continue;
          element.orderKey = orderKey;
          reordered.push(id);
        }
        state.order = orderOf(state.elements);
      });
      changed(reordered);
    },

    applyAuthoritative: (elements, removedIds) =>
      set((state) => {
        const removed = new Set(removedIds);
        // Connectors of removed elements were deleted with them on the server (cascade policy).
        for (const element of Object.values(state.elements)) {
          if (element.type === 'CONNECTOR' && isAttachedTo(element, removed))
            removed.add(element.id);
        }
        for (const id of removed) delete state.elements[id];
        for (const element of elements) state.elements[element.id] = element;
        syncConnectors(state.elements, new Set([...removedIds, ...elements.map((e) => e.id)]));
        state.order = orderOf(state.elements);
      }),

    acknowledge: (elements) =>
      set((state) => {
        for (const committed of elements) {
          const element = state.elements[committed.id];
          if (!element) continue;
          element.version = committed.version;
          element.createdBy = committed.createdBy;
          element.updatedBy = committed.updatedBy;
          element.createdAt = committed.createdAt;
          element.updatedAt = committed.updatedAt;
        }
      }),

    reset: () =>
      set((state) => {
        state.session = null;
        state.elements = {};
        state.order = [];
      }),
  })),
);
