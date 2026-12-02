import type { UserId } from '../../../shared/domain';
import type { CanvasElement, ElementId } from './canvas-element';

export const CANVAS_ELEMENT_REPOSITORY = Symbol('CanvasElementRepository');

export interface CanvasElementRepository {
  /** Elements with these ids on the board (deleted ones included); ids from other boards are not returned. */
  findByIds(boardId: string, ids: readonly string[]): Promise<CanvasElement[]>;
  /** Whether any of these ids is used by an element on another board. */
  existsOnOtherBoard(boardId: string, ids: readonly string[]): Promise<boolean>;
  /** Connectors on the board, not deleted, attached to any of the elements. */
  findConnectorsAttachedTo(
    boardId: string,
    elementIds: readonly ElementId[],
  ): Promise<CanvasElement[]>;
  /** Elements on the board, not deleted, whose parent is one of these elements (direct members only). */
  findLiveChildren(boardId: string, parentIds: readonly string[]): Promise<CanvasElement[]>;
  saveAll(elements: readonly CanvasElement[]): Promise<void>;
}

export const BOARD_REVISIONS = Symbol('BoardRevisions');

/**
 * Board-level canvas revision (spec 11, 19). `lock` must run inside a transaction: it serializes commits for one
 * board with a row lock (`SELECT … FOR UPDATE`) and returns the current revision.
 */
export interface BoardRevisions {
  lock(boardId: string, now: Date): Promise<bigint>;
  advance(boardId: string, revision: bigint, now: Date): Promise<void>;
}

/** A committed operation batch (spec 15 "BoardOperation"). */
export interface JournalEntry {
  operationId: string;
  boardId: string;
  revision: bigint;
  baseRevision: bigint;
  actorId: UserId;
  clientId: string;
  /** Operation type, or `BATCH` for mixed batches. */
  type: string;
  /** The submitted element operations (JSON). */
  payload: unknown;
  /** Element states after the batch (JSON). */
  result: unknown;
  createdAt: Date;
}

export const OPERATION_JOURNAL = Symbol('OperationJournal');

export interface OperationJournal {
  /** Idempotency lookup (unique boardId + operationId, spec 11). */
  find(boardId: string, operationId: string): Promise<JournalEntry | null>;
  append(entry: JournalEntry): Promise<void>;
}
