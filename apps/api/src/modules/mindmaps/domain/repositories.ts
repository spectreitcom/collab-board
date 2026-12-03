import type { UserId } from '../../../shared/domain';
import type { MindMap, MindMapProps } from './mind-map';
import type { Topic, TopicProps } from './topic';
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
  saveAll(topics: readonly Topic[]): Promise<void>;
}

/** A topic state as stored in the journal (JSON: dates are ISO strings). */
export type JournalTopic = Omit<TopicProps, 'createdAt' | 'updatedAt' | 'deletedAt'> & {
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

/** A server adjustment of a topic: re-attached to another parent, or a move rejected (it would create a cycle). */
export interface JournalResolution {
  topicId: string;
  kind: 'REATTACHED' | 'MOVE_REJECTED';
  parentId: string | null;
}

/**
 * The `result` of a journal entry: every changed topic (soft-deleted included), the settings if they changed, and the
 * resolutions (returned again when the batch is replayed with the same `operationId`).
 */
export interface MindMapJournalResult {
  topics: JournalTopic[];
  /** Settings fields before MM2 (layout, version) only; older rows are completed with defaults when read. */
  settings:
    | (Pick<MindMapProps, 'layout' | 'version'> &
        Partial<
          Pick<
            MindMapProps,
            | 'theme'
            | 'branchColoring'
            | 'lineStyle'
            | 'spacing'
            | 'lineWidth'
            | 'taperedBranches'
            | 'fontFamily'
            | 'backgroundPattern'
          >
        >)
    | null;
  resolutions: JournalResolution[];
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
  /** Changed topic and settings states after the batch. */
  result: MindMapJournalResult;
  createdAt: Date;
}

export const MIND_MAP_JOURNAL = Symbol('MindMapJournal');

export interface MindMapJournal {
  /** Idempotency lookup (unique boardId + operationId). */
  find(boardId: string, operationId: string): Promise<MindMapJournalEntry | null>;
  append(entry: MindMapJournalEntry): Promise<void>;
}
