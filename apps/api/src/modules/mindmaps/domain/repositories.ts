import type { MindMapBoundary, MindMapRelationship, MindMapSummary } from '@board/contracts';

import type { UserId } from '../../../shared/domain';
import type { MindMap, MindMapProps } from './mind-map';
import type { Relationship } from './relationship';
import type { Topic, TopicProps } from './topic';
import type { TopicRange } from './topic-range';
import type { AncestorChain } from './topic-tree';

export const MIND_MAP_REPOSITORY = Symbol('MindMapRepository');

export interface MindMapRepository {
  /**
   * Row-locks the map of the board (`SELECT … FOR UPDATE`), serializing commits; creates the map row and the root
   * topic when missing. Must run inside a transaction.
   */
  lock(boardId: string, now: Date): Promise<MindMap>;
  save(map: MindMap): Promise<void>;
  /** Every live topic, relationship, boundary and summary of the map (soft-deleted rows excluded). */
  liveContent(boardId: string): Promise<MindMapContent>;
  /**
   * Creates a new map (its row, topics, relationships and ranges, all on `map.boardId`) in bulk. The map must not
   * exist yet. Must run inside a transaction.
   */
  copyMap(map: MindMap, content: MindMapContent): Promise<void>;
}

/** The objects that define a map besides its settings. */
export interface MindMapContent {
  topics: Topic[];
  relationships: Relationship[];
  ranges: TopicRange[];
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
  /** Live direct children of the topic (summary topics included), ordered by `(orderKey, id)`. */
  liveChildrenOrdered(boardId: string, parentId: string): Promise<Topic[]>;
  countLive(boardId: string): Promise<number>;
  /** Whether a live topic of the map shows this image asset. */
  liveReferencesImage(boardId: string, assetId: string): Promise<boolean>;
  saveAll(topics: readonly Topic[]): Promise<void>;
}

export const RELATIONSHIP_REPOSITORY = Symbol('RelationshipRepository');

export interface RelationshipRepository {
  /** Relationships with these ids on the map, deleted ones included. */
  findByIds(boardId: string, ids: readonly string[]): Promise<Relationship[]>;
  /** Live relationships with an endpoint among the topics. */
  findLiveTouching(boardId: string, topicIds: readonly string[]): Promise<Relationship[]>;
  countLive(boardId: string): Promise<number>;
  saveAll(relationships: readonly Relationship[]): Promise<void>;
}

export const RANGE_REPOSITORY = Symbol('TopicRangeRepository');

/** Boundaries and summaries (one id space per map). */
export interface TopicRangeRepository {
  /** Ranges with these ids on the map, deleted ones included. */
  findByIds(boardId: string, ids: readonly string[]): Promise<TopicRange[]>;
  /** Live ranges whose parent topic is one of these. */
  findLiveByParents(boardId: string, parentTopicIds: readonly string[]): Promise<TopicRange[]>;
  saveAll(ranges: readonly TopicRange[]): Promise<void>;
}

/** A topic state as stored in the journal (JSON: dates are ISO strings). */
export type JournalTopic = Omit<TopicProps, 'createdAt' | 'updatedAt' | 'deletedAt'> & {
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

/** A server adjustment: a topic re-attached or its move rejected, a relationship dropped, a range normalised. */
export type JournalResolution =
  | { kind: 'REATTACHED' | 'MOVE_REJECTED'; topicId: string; parentId: string | null }
  | { kind: 'RELATIONSHIP_DROPPED'; relationshipId: string }
  | { kind: 'RANGE_NORMALISED'; rangeId: string };

/**
 * The `result` of a journal entry: every changed topic, relationship, boundary and summary (soft-deleted included),
 * the settings if they changed, and the resolutions (returned again when the batch is replayed with the same
 * `operationId`). Entries written before MM3 have no structure arrays.
 */
export interface MindMapJournalResult {
  topics: JournalTopic[];
  relationships?: MindMapRelationship[];
  boundaries?: MindMapBoundary[];
  summaries?: MindMapSummary[];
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
