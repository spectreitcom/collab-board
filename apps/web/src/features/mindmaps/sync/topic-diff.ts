import type { MindMapOperation, MindMapTopic } from '@board/contracts';

/*
 * Turns local edits into mind map operations (same model as the canvas `diffElement`): the difference between the
 * last state confirmed by the server and the current editor state of one topic becomes one operation with the
 * confirmed version as `expectedVersion`.
 */

export interface TopicDiff {
  operation: MindMapOperation;
  /** More changes remain after this operation (they need the version it produces). */
  partial: boolean;
}

/**
 * The operation turning `base` (server-confirmed, or undefined when new) into `current` (undefined when removed).
 * `tombstone` is the last known server state of a topic deleted on the server: bringing it back (undo, redo) restores
 * it instead of adding it again; differences from the restored state follow in the next batch.
 */
export function diffTopic(
  base: MindMapTopic | undefined,
  current: MindMapTopic | undefined,
  tombstone?: MindMapTopic,
): TopicDiff | null {
  if (!base && !current) return null;
  if (!base && tombstone) {
    return {
      operation: {
        type: 'RESTORE_TOPIC',
        topicId: tombstone.id,
        expectedVersion: tombstone.version,
        payload: {},
      },
      partial: diffTopic({ ...tombstone, deletedAt: null }, current) !== null,
    };
  }
  if (!base) {
    const { id, parentId, orderKey, side, title } = current!;
    return {
      operation: { type: 'ADD_TOPIC', topicId: id, payload: { parentId, orderKey, side, title } },
      partial: false,
    };
  }
  const topicId = base.id;
  const expectedVersion = base.version;
  if (!current) {
    return {
      operation: { type: 'DELETE_TOPIC', topicId, expectedVersion, payload: {} },
      partial: false,
    };
  }
  const moved =
    base.parentId !== current.parentId ||
    base.orderKey !== current.orderKey ||
    base.side !== current.side;
  const renamed = base.title !== current.title;
  if (moved) {
    const { parentId, orderKey, side } = current;
    return {
      operation: {
        type: 'MOVE_TOPIC',
        topicId,
        expectedVersion,
        payload: { parentId, orderKey, side },
      },
      partial: renamed,
    };
  }
  if (renamed) {
    return {
      operation: {
        type: 'UPDATE_TOPIC',
        topicId,
        expectedVersion,
        payload: { changes: { title: current.title } },
      },
      partial: false,
    };
  }
  return null;
}
