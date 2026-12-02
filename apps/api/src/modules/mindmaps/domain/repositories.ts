import type { UserId } from '../../../shared/domain';
import type { MindMap } from './mind-map';
import type { Topic } from './topic';
import type { AncestorChain } from './topic-tree';

export const MIND_MAP_REPOSITORY = Symbol('MindMapRepository');

export interface MindMapRepository {
  /**
   * Row-locks the map of the board (`SELECT … FOR UPDATE`), serializing commits; creates the map row and the root
   * topic when missing. Must run inside a transaction.
   */
  lock(boardId: string, now: Date): Promise<MindMap>;
  save(map: MindMap): Promise<void>;
}

export const TOPIC_REPOSITORY = Symbol('TopicRepository');

export interface TopicRepository {
  /** Topics with these ids on the map; ids from other boards are not returned. */
  findByIds(
    boardId: string,
    ids: readonly string[],
    opts: { includeDeleted: boolean },
  ): Promise<Topic[]>;
  /** The topic followed by its ancestors up to the root (deleted ones included). */
  ancestorChain(boardId: string, topicId: string): Promise<AncestorChain>;
  /** Live topics below the topic (the topic itself excluded). */
  liveDescendantIds(boardId: string, topicId: string): Promise<string[]>;
  countLive(boardId: string): Promise<number>;
  /** Whether the id is used by a topic on another board. */
  existsElsewhere(id: string, boardId: string): Promise<boolean>;
  saveAll(topics: readonly Topic[]): Promise<void>;
}

/** A committed operation batch; same shape as the canvas `JournalEntry`. */
export interface MindMapJournalEntry {
  operationId: string;
  boardId: string;
  revision: bigint;
  baseRevision: bigint;
  actorId: UserId;
  clientId: string;
  /** Operation type, or `BATCH` for mixed batches. */
  type: string;
  /** The submitted operations (JSON). */
  payload: unknown;
  /** Topic states after the batch (JSON). */
  result: unknown;
  createdAt: Date;
}

export const MIND_MAP_JOURNAL = Symbol('MindMapJournal');

export interface MindMapJournal {
  /** Idempotency lookup (unique boardId + operationId). */
  find(boardId: string, operationId: string): Promise<MindMapJournalEntry | null>;
  append(entry: MindMapJournalEntry): Promise<void>;
}
