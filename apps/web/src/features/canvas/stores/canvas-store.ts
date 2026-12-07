import type { CanvasElement, ElementProperties } from '@board/contracts';
import { scaleFlatPoints, sortByOrder } from '@board/canvas-engine';
import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';

import { connectorGeometry, isAttachedTo } from '../model/connectors';
import {
  derivedHeightOf,
  hasDerivedHeight,
  normalizeBox,
  withPropertyDefaults,
} from '../model/element-model';
import {
  ancestorsOf,
  childrenIndex,
  groupBounds,
  layeredOrder,
  withDescendants,
} from '../model/hierarchy';

export interface EditorSession {
  boardId: string;
  userId: string;
  /** From the board's effective permissions (the API stays the authority). */
  canEdit: boolean;
  /** May add comment threads (spec 8.3); false when the board is archived. Defaults to false. */
  canComment?: boolean;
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
  /** Group or frame the element belongs to (null: none). */
  parentId?: string | null;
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
  setCanComment: (canComment: boolean) => void;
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
  /** Puts elements back into given states (null = absent) as a local change — used by undo and redo. */
  restoreStates: (states: ReadonlyMap<string, CanvasElement | null>) => void;
  reset: () => void;
}

/** Locally changed elements and their states before the change (absent = did not exist). */
export interface CanvasChange {
  ids: readonly string[];
  previous: Readonly<Record<string, CanvasElement>>;
}
type ChangeListener = (change: CanvasChange) => void;
const changeListeners = new Set<ChangeListener>();

/**
 * Local edits (add, update, remove, reorder, history) are reported to subscribers — the canvas sync turns them into
 * board operations, the undo history records them. Connector and group geometry that only follows other elements is
 * derived, not reported; nor is server state applied with `applyAuthoritative`.
 */
export function subscribeCanvasChanges(listener: ChangeListener): () => void {
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
}

function changed(ids: readonly string[], previous: Readonly<Record<string, CanvasElement>>): void {
  if (ids.length === 0) return;
  for (const listener of changeListeners) listener({ ids, previous });
}

/** Render order, bottom to top: frames below other elements, each by order key (then id). */
function orderOf(elements: Record<string, CanvasElement>): string[] {
  return layeredOrder(
    elements,
    sortByOrder(Object.values(elements)).map((e) => e.id),
  );
}

/** Derived geometry: connectors follow their ends, groups the bounds of their members. */
function syncDerived(elements: Record<string, CanvasElement>, changed: ReadonlySet<string>): void {
  const touched = syncConnectors(elements, changed);
  syncGroups(elements, new Set([...changed, ...touched]));
}

/**
 * Keeps connector geometry in sync: connectors attached to `changed` elements (or changed themselves) get their end
 * positions and bounding box recomputed. Returns the connectors it updated.
 */
function syncConnectors(
  elements: Record<string, CanvasElement>,
  changed: ReadonlySet<string>,
): string[] {
  const updated: string[] = [];
  for (const element of Object.values(elements)) {
    if (element.type !== 'CONNECTOR') continue;
    if (!changed.has(element.id) && !isAttachedTo(element, changed)) continue;
    updated.push(element.id);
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
  return updated;
}

/** Groups containing `changed` elements (or changed themselves) take the bounds of their members. */
function syncGroups(elements: Record<string, CanvasElement>, changed: ReadonlySet<string>): void {
  const groups = new Set<string>();
  for (const id of changed) {
    if (elements[id]?.type === 'GROUP') groups.add(id);
    for (const ancestor of ancestorsOf(elements, id)) {
      if (ancestor.type === 'GROUP') groups.add(ancestor.id);
    }
  }
  if (groups.size === 0) return;
  const index = childrenIndex(elements);
  for (const id of groups) {
    const group = elements[id]!;
    const bounds = groupBounds(elements, id, index);
    if (!bounds) continue;
    const box = normalizeBox('GROUP', { ...bounds, rotation: 0 });
    if (
      box.x === group.x &&
      box.y === group.y &&
      box.width === group.width &&
      box.height === group.height &&
      group.rotation === 0
    )
      continue;
    elements[id] = { ...group, ...box };
  }
}

/** `ids` plus everything deleted with them: members of containers, connectors attached to any of them. */
function withCascade(elements: Record<string, CanvasElement>, ids: Iterable<string>): Set<string> {
  const removed = withDescendants(elements, ids);
  let found = true;
  while (found) {
    found = false;
    for (const element of Object.values(elements)) {
      if (removed.has(element.id) || element.type !== 'CONNECTOR') continue;
      if (!isAttachedTo(element, removed)) continue;
      removed.add(element.id);
      found = true;
    }
  }
  return removed;
}

/**
 * Local editor model (spec 22): loaded from the canvas snapshot; local changes are reported to the canvas sync, which
 * persists them as board operations (versions are assigned by the server).
 */
export const useCanvasStore = create<CanvasState>()(
  immer((set, get) => ({
    session: null,
    elements: {},
    order: [],

    start: (session, elements = []) =>
      set((state) => {
        state.session = session;
        state.elements = Object.fromEntries(elements.map((e) => [e.id, withPropertyDefaults(e)]));
        // Stored connector positions are only the last known ones: derive them from the loaded elements.
        syncDerived(state.elements, new Set(Object.keys(state.elements)));
        state.order = orderOf(state.elements);
      }),

    setCanEdit: (canEdit) =>
      set((state) => {
        if (state.session) state.session.canEdit = canEdit;
      }),

    setCanComment: (canComment) =>
      set((state) => {
        if (state.session) state.session.canComment = canComment;
      }),

    add: (elements) => {
      const previous = get().elements;
      set((state) => {
        for (const element of elements) state.elements[element.id] = withPropertyDefaults(element);
        syncDerived(state.elements, new Set(elements.map((e) => e.id)));
        state.order = orderOf(state.elements);
      });
      changed(
        elements.map((e) => e.id),
        previous,
      );
    },

    update: (patches) => {
      const previous = get().elements;
      const updated: string[] = [];
      set((state) => {
        const now = new Date().toISOString();
        for (const [id, patch] of Object.entries(patches)) {
          const element = state.elements[id];
          if (!element) continue;
          const { properties, ...fields } = patch;
          const previous = { width: element.width, height: element.height };
          // An entity's or class's height follows its (possibly patched) font size and rows.
          const derivedHeight = hasDerivedHeight(element.type)
            ? derivedHeightOf(element.type, {
                ...element.properties,
                ...properties,
              } as ElementProperties)
            : undefined;
          const box = normalizeBox(
            element.type,
            {
              x: fields.x ?? element.x,
              y: fields.y ?? element.y,
              width: fields.width ?? element.width,
              height: fields.height ?? element.height,
              rotation: fields.rotation ?? element.rotation,
            },
            derivedHeight,
          );
          Object.assign(element, box);
          if (fields.opacity !== undefined)
            element.opacity = Math.min(Math.max(fields.opacity, 0), 1);
          if (fields.locked !== undefined) element.locked = fields.locked;
          if (fields.visible !== undefined) element.visible = fields.visible;
          if (fields.parentId !== undefined) element.parentId = fields.parentId;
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
        syncDerived(state.elements, new Set(Object.keys(patches)));
      });
      changed(updated, previous);
    },

    /**
     * Deleting an element also deletes its connectors, and deleting a group or frame its members (explicit cascade
     * policy, spec 10.13 — the server applies the same policy).
     */
    remove: (ids) => {
      const previous = get().elements;
      let removed = new Set<string>();
      set((state) => {
        removed = withCascade(state.elements, ids);
        const parents = [...removed].map((id) => state.elements[id]!.parentId);
        for (const id of removed) delete state.elements[id];
        // Groups that lost members shrink to the rest.
        syncGroups(state.elements, new Set(parents.filter((p): p is string => p !== null)));
        state.order = orderOf(state.elements);
      });
      changed([...removed], previous);
    },

    setOrderKeys: (changes) => {
      const previous = get().elements;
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
      changed(reordered, previous);
    },

    applyAuthoritative: (elements, removedIds) =>
      set((state) => {
        // Connectors and members of removed elements were deleted with them on the server (cascade policy).
        const removed = withCascade(state.elements, removedIds);
        const parents = [...removed].map((id) => state.elements[id]?.parentId ?? null);
        for (const id of removed) delete state.elements[id];
        for (const element of elements) state.elements[element.id] = withPropertyDefaults(element);
        syncDerived(
          state.elements,
          new Set([
            ...elements.map((e) => e.id),
            ...parents.filter((p): p is string => p !== null),
          ]),
        );
        state.order = orderOf(state.elements);
      }),

    restoreStates: (states) => {
      const previous = get().elements;
      set((state) => {
        for (const [id, element] of states) {
          if (element) state.elements[id] = element;
          else delete state.elements[id];
        }
        syncDerived(state.elements, new Set(states.keys()));
        state.order = orderOf(state.elements);
      });
      changed([...states.keys()], previous);
    },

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
