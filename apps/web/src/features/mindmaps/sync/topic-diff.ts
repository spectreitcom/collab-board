import { emptyTopicContent, type MindMapOperation, type MindMapTopic } from '@board/contracts';

import { contentChanges, sameValue } from '../model/topic-content';

/*
 * Turns local edits into mind map operations (same model as the canvas `diffElement`): the difference between the
 * last state confirmed by the server and the current editor state of one topic becomes one operation with the
 * confirmed version as `expectedVersion`.
 */

export interface TopicDiff {
  operation: MindMapOperation;
  /** Sent right after `operation`, in the same batch (detaching a new floating topic). */
  then?: MindMapOperation;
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
    const { id, orderKey, title } = current!;
    // A new floating topic is added under the root (ADD_TOPIC needs a parent) and detached by a MOVE_TOPIC right
    // after it in the same batch, so it is never saved as an ordinary root child.
    const floating = current!.parentId === null;
    const parentId = floating ? current!.boardId : current!.parentId;
    const side = floating ? 'RIGHT' : current!.side;
    // ADD_TOPIC carries the title only; other content (set before the add was sent) follows as an update.
    const added = { ...current!, ...emptyTopicContent(), title };
    const add: TopicDiff = {
      operation: { type: 'ADD_TOPIC', topicId: id, payload: { parentId, orderKey, side, title } },
      partial: Object.keys(contentChanges(added, current!)).length > 0,
    };
    if (!floating) return add;
    return {
      ...add,
      then: {
        type: 'MOVE_TOPIC',
        topicId: id,
        // The version ADD_TOPIC creates.
        expectedVersion: 1,
        payload: {
          parentId: null,
          orderKey,
          side: null,
          floatingPosition: current!.floatingPosition ?? null,
        },
      },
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
    base.side !== current.side ||
    !sameValue(base.floatingPosition, current.floatingPosition);
  const changes = contentChanges(base, current);
  const edited = Object.keys(changes).length > 0;
  if (moved) {
    const { parentId, orderKey, side } = current;
    // `floatingPosition` detaches or repositions a floating topic (parentId null); null attaches it.
    const floatingPosition = parentId === null ? (current.floatingPosition ?? null) : null;
    return {
      operation: {
        type: 'MOVE_TOPIC',
        topicId,
        expectedVersion,
        payload: { parentId, orderKey, side, floatingPosition },
      },
      partial: edited,
    };
  }
  if (edited) {
    // Ruling P9: a new image asset goes in an UPDATE_TOPIC of its own, after the rest of the content. The server may
    // refuse the asset (ASSET_NOT_USABLE), and a refusal reverts the whole operation: this way it costs only the image.
    const { image, ...rest } = changes;
    if (image && image.assetId !== base.image?.assetId && Object.keys(rest).length > 0) {
      return {
        operation: { type: 'UPDATE_TOPIC', topicId, expectedVersion, payload: { changes: rest } },
        partial: true,
      };
    }
    return {
      operation: { type: 'UPDATE_TOPIC', topicId, expectedVersion, payload: { changes } },
      partial: false,
    };
  }
  return null;
}
