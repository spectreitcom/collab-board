import type { MindMapOperation, MindMapTopic } from '@board/contracts';
import { ApiError } from '@board/api-client';

import type { StructureKind, StructureObject } from '../model/structure';

import type { MindMapSyncApi } from './mindmap-sync';

/*
 * Helpers for batches the server rejects without a version conflict (spec: no keyboard work may be silently lost):
 * board-wide rejections fail every operation alike; any other rejection belongs to some operations of the batch,
 * which the sync isolates by re-sending the batch in halves.
 */

/** Rejections of the whole board (access, kind, archive): every operation of the batch would fail the same way. */
const BOARD_REASONS = new Set([
  'BOARD_NOT_FOUND',
  'BOARD_PERMISSION_DENIED',
  'BOARD_ARCHIVED',
  'WRONG_BOARD_KIND',
  'BOARD_MISMATCH',
]);

export function isBoardRejection(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    ((error.reason !== undefined && BOARD_REASONS.has(error.reason)) ||
      (error.status === 404 && !error.reason?.startsWith('TOPIC_')))
  );
}

/**
 * A 403 that is not about access to the board (the CSRF / Origin check refused the request): nothing is wrong with
 * the operations, so they are kept and re-sent rather than reverted.
 */
export function isRequestRefused(error: unknown): boolean {
  return error instanceof ApiError && error.status === 403 && !isBoardRejection(error);
}

/** The two halves a rejected batch is re-sent in (order kept: parents stay before children). */
export function halves(
  operations: readonly MindMapOperation[],
): [MindMapOperation[], MindMapOperation[]] {
  const middle = Math.ceil(operations.length / 2);
  return [operations.slice(0, middle), operations.slice(middle)];
}

/** The title the user loses when `operation` is dropped ('' for none). */
export function rejectedTitle(
  operation: MindMapOperation,
  local: MindMapTopic | undefined,
): string {
  switch (operation.type) {
    case 'ADD_TOPIC':
      return operation.payload.title;
    case 'UPDATE_TOPIC':
      return operation.payload.changes.title ?? '';
    case 'UPDATE_MAP':
      return '';
    case 'MOVE_TOPIC':
    case 'DELETE_TOPIC':
    case 'RESTORE_TOPIC':
      return local?.title ?? '';
    // ADD_SUMMARY creates the summary topic with its title; other structure operations carry no topic title.
    case 'ADD_SUMMARY':
      return operation.payload.title;
    case 'ADD_RELATIONSHIP':
    case 'UPDATE_RELATIONSHIP':
    case 'DELETE_RELATIONSHIP':
    case 'RESTORE_RELATIONSHIP':
    case 'ADD_BOUNDARY':
    case 'UPDATE_BOUNDARY':
    case 'DELETE_BOUNDARY':
    case 'RESTORE_BOUNDARY':
    case 'UPDATE_SUMMARY':
    case 'DELETE_SUMMARY':
    case 'RESTORE_SUMMARY':
      return '';
  }
}

/** The parent an operation asked for (to tell whether the server placed the topic elsewhere). */
export function requestedParent(
  operations: readonly MindMapOperation[],
  id: string,
): string | null | undefined {
  for (const op of operations) {
    if ((op.type === 'ADD_TOPIC' || op.type === 'MOVE_TOPIC') && op.topicId === id)
      return op.payload.parentId;
  }
  return undefined;
}

/** An add the server can reject because its id is already used on the map (e.g. saved before, its response lost). */
export type ExistingAdd = Extract<
  MindMapOperation,
  { type: 'ADD_TOPIC' | 'ADD_RELATIONSHIP' | 'ADD_BOUNDARY' | 'ADD_SUMMARY' }
>;

/** The reason the server gives for an add whose id is already used (boundaries and summaries share ids). */
const EXISTS_REASONS: Record<ExistingAdd['type'], string> = {
  ADD_TOPIC: 'TOPIC_EXISTS',
  ADD_RELATIONSHIP: 'RELATIONSHIP_EXISTS',
  ADD_BOUNDARY: 'RANGE_EXISTS',
  ADD_SUMMARY: 'RANGE_EXISTS',
};

/** Whether `error` rejected `operation` because the object it adds already exists on the server. */
export function isExistingAdd(
  operation: MindMapOperation,
  error: unknown,
): operation is ExistingAdd {
  return (
    error instanceof ApiError &&
    Object.hasOwn(EXISTS_REASONS, operation.type) &&
    error.reason === EXISTS_REASONS[operation.type as ExistingAdd['type']]
  );
}

/** Objects the change journal reports: topics and structure objects. */
export type JournalKind = 'topics' | StructureKind;
export type JournalObject<K extends JournalKind> = K extends StructureKind
  ? StructureObject<K>
  : MindMapTopic;

/** The latest server state of an object from the whole change journal (undefined: unknown or unreachable). */
export async function findServerState<K extends JournalKind>(
  api: MindMapSyncApi,
  boardId: string,
  kind: K,
  id: string,
): Promise<JournalObject<K> | undefined> {
  let found: { id: string; version: number } | undefined;
  try {
    for (let after = '0'; ;) {
      const page = await api.changes(boardId, after);
      for (const committed of page.operations) {
        const objects: readonly { id: string; version: number }[] = committed[kind];
        for (const object of objects)
          if (object.id === id && (!found || object.version >= found.version)) found = object;
      }
      const last = page.operations.at(-1)?.revision;
      if (!page.hasMore || !last) break;
      after = last;
    }
  } catch {
    return undefined;
  }
  return found as JournalObject<K> | undefined;
}
