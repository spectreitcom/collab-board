import type { TopicResolution } from '@board/contracts';

import type { UserId } from '../../../shared/domain';
import type {
  MindMap,
  Relationship,
  RelationshipProps,
  Topic,
  TopicProps,
  TopicRange,
  TopicRangeKind,
  TopicRangeProps,
} from '../domain';

export type ConflictTarget = 'TOPIC' | 'RELATIONSHIP' | TopicRangeKind;

/** Raised inside the batch for a target that does not exist on the map (reported with `current: null`). */
export class MissingTargetSignal extends Error {
  constructor(
    readonly target: ConflictTarget,
    readonly targetId: string,
  ) {
    super('missing target');
  }
}

/**
 * State of one batch: the in-memory working sets later operations see, the stored states of what was loaded (for
 * conflict responses) and what changed. Passed explicitly to every collaborator of the handler.
 */
export interface BatchState {
  readonly boardId: string;
  readonly actor: UserId;
  readonly now: Date;
  readonly map: MindMap;
  /** Topics loaded or created so far (deleted ones included); mutated by the operations. */
  readonly working: Map<string, Topic>;
  /** Stored states of loaded topics before the batch, for conflict responses. */
  readonly stored: Map<string, TopicProps>;
  readonly changed: Map<string, Topic>;
  readonly resolutions: TopicResolution[];
  /** Ids returned by a `liveDescendantIds` query: their stored subtrees are already loaded. */
  readonly covered: Set<string>;
  /** Parents whose stored live children are already in `working`. */
  readonly childrenLoaded: Set<string>;
  /**
   * Live topics on the map as the batch sees them. Only meaningful when loaded (the batch adds or restores topics);
   * otherwise it is merely adjusted and never consulted.
   */
  liveCount: number;
  settingsChanged: boolean;
  /** Relationships loaded or created so far (deleted ones included), their stored states and the changed ones. */
  readonly relationships: Map<string, Relationship>;
  readonly storedRelationships: Map<string, RelationshipProps>;
  readonly changedRelationships: Map<string, Relationship>;
  /**
   * Live relationships on the map as the batch sees them. Only meaningful when loaded (the batch adds or restores a
   * relationship); otherwise it is merely adjusted and never consulted.
   */
  liveRelationships: number;
  /** Boundaries and summaries, as for relationships. */
  readonly ranges: Map<string, TopicRange>;
  readonly storedRanges: Map<string, TopicRangeProps>;
  readonly changedRanges: Map<string, TopicRange>;
  /** Parents whose children were added, moved, deleted or restored: their live ranges are re-normalised at the end. */
  readonly affectedParents: Set<string>;
}

export function newBatchState(boardId: string, map: MindMap, actor: UserId, now: Date): BatchState {
  return {
    boardId,
    actor,
    now,
    map,
    working: new Map(),
    stored: new Map(),
    changed: new Map(),
    resolutions: [],
    covered: new Set(),
    childrenLoaded: new Set(),
    liveCount: 0,
    settingsChanged: false,
    relationships: new Map(),
    storedRelationships: new Map(),
    changedRelationships: new Map(),
    liveRelationships: 0,
    ranges: new Map(),
    storedRanges: new Map(),
    changedRanges: new Map(),
    affectedParents: new Set(),
  };
}

/** Marks parents whose ranges must be re-normalised at the end of the batch. */
export function affect(state: BatchState, ...parentIds: (string | null)[]): void {
  for (const parentId of parentIds) if (parentId !== null) state.affectedParents.add(parentId);
}

/** Reports a range normalised (once per range). */
export function reportNormalised(state: BatchState, rangeId: string): void {
  const reported = state.resolutions.some(
    (r) => r.kind === 'RANGE_NORMALISED' && r.rangeId === rangeId,
  );
  if (!reported) state.resolutions.push({ kind: 'RANGE_NORMALISED', rangeId });
}
