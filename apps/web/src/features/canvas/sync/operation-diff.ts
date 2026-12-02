import type { CanvasElement, CanvasElementDraft, ElementOperation } from '@board/contracts';

/*
 * Turns local edits into canvas operations (spec 11): the difference between the last state confirmed by the server
 * and the current editor state of one element becomes one operation with the confirmed version as
 * `expectedVersion`.
 */

const GEOMETRY = ['x', 'y', 'width', 'height', 'rotation'] as const;
const FIELDS = [...GEOMETRY, 'opacity', 'locked', 'visible', 'orderKey', 'parentId'] as const;
type Field = (typeof FIELDS)[number];

export function toDraft(element: CanvasElement): CanvasElementDraft {
  const {
    boardId: _boardId,
    version: _version,
    createdBy: _createdBy,
    updatedBy: _updatedBy,
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    deletedAt: _deletedAt,
    ...draft
  } = element;
  return draft;
}

function same(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

export interface ElementDiff {
  operation: ElementOperation;
  /** More changes remain after this operation (they need the version it produces). */
  partial: boolean;
}

/**
 * The operation turning `base` (server-confirmed, or undefined when new) into `current` (undefined when removed).
 * `deleted` is the last known server state of an element that was deleted on the server: bringing it back (undo, redo)
 * restores it instead of creating it again; differences from the restored state follow in the next batch.
 */
export function diffElement(
  base: CanvasElement | undefined,
  current: CanvasElement | undefined,
  deleted?: CanvasElement,
): ElementDiff | null {
  if (!base && !current) return null;
  if (!base && deleted) {
    const restored = { ...deleted, deletedAt: null };
    return {
      operation: {
        type: 'RESTORE_ELEMENT',
        elementId: deleted.id,
        expectedVersion: deleted.version,
        payload: {},
      },
      partial: diffElement(restored, current) !== null,
    };
  }
  if (!base) {
    const element = toDraft(current!);
    return {
      operation: { type: 'CREATE_ELEMENT', elementId: element.id, payload: { element } },
      partial: false,
    };
  }
  const elementId = base.id;
  const expectedVersion = base.version;
  if (!current) {
    return {
      operation: { type: 'DELETE_ELEMENT', elementId, expectedVersion, payload: {} },
      partial: false,
    };
  }

  const fields = FIELDS.filter((field) => base[field] !== current[field]);
  const baseProps = base.properties as Record<string, unknown>;
  const currentProps = current.properties as Record<string, unknown>;
  const props = Object.keys(currentProps).filter((key) => !same(baseProps[key], currentProps[key]));
  if (fields.length === 0 && props.length === 0) return null;

  // A locked element accepts only being unlocked; the rest follows in the next batch.
  if (base.locked && !current.locked && (fields.length > 1 || props.length > 0)) {
    return {
      operation: {
        type: 'UPDATE_ELEMENT',
        elementId,
        expectedVersion,
        payload: { changes: { locked: false } },
      },
      partial: true,
    };
  }

  const only = (...allowed: Field[]) =>
    props.length === 0 && fields.every((field) => allowed.includes(field));
  const { x, y, width, height, rotation } = current;
  let operation: ElementOperation;
  if (only('x', 'y')) {
    operation = { type: 'MOVE_ELEMENT', elementId, expectedVersion, payload: { x, y } };
  } else if (only('x', 'y', 'width', 'height')) {
    operation = {
      type: 'RESIZE_ELEMENT',
      elementId,
      expectedVersion,
      payload: { x, y, width, height },
    };
  } else if (only('x', 'y', 'rotation')) {
    operation = { type: 'ROTATE_ELEMENT', elementId, expectedVersion, payload: { x, y, rotation } };
  } else if (only('orderKey')) {
    operation = {
      type: 'REORDER_ELEMENT',
      elementId,
      expectedVersion,
      payload: { orderKey: current.orderKey },
    };
  } else {
    const changes: Record<string, unknown> = {};
    for (const field of fields) changes[field] = current[field];
    if (props.length > 0)
      changes.properties = Object.fromEntries(props.map((key) => [key, currentProps[key]]));
    operation = { type: 'UPDATE_ELEMENT', elementId, expectedVersion, payload: { changes } };
  }
  return { operation, partial: false };
}
