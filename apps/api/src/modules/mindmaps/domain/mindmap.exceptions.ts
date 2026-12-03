import { DomainException } from '../../../shared/domain';

/** The root topic (`id === boardId`) can be renamed but never moved or deleted. */
export class RootTopicImmutableException extends DomainException {
  readonly reason = 'ROOT_TOPIC_IMMUTABLE';
  readonly category = 'RULE_VIOLATION' as const;
  constructor() {
    super('The root topic cannot be moved or deleted');
  }
}

/** Optimistic concurrency: the topic changed since the client last saw it. */
export class TopicVersionConflictException extends DomainException {
  readonly reason = 'TOPIC_VERSION_CONFLICT';
  readonly category = 'VERSION_CONFLICT' as const;
  constructor(readonly topicId: string) {
    super('The topic was changed by someone else');
  }
}

export class TopicNotFoundException extends DomainException {
  readonly reason = 'TOPIC_NOT_FOUND';
  readonly category = 'NOT_FOUND' as const;
  constructor(readonly topicId: string) {
    super('Topic not found');
  }
}

export class TopicLimitExceededException extends DomainException {
  readonly reason = 'TOPIC_LIMIT_EXCEEDED';
  readonly category = 'RULE_VIOLATION' as const;
  constructor(limit: number) {
    super(`A mind map can have at most ${limit} topics`);
  }
}

/** Optimistic concurrency for map settings (layout). */
export class MindMapVersionConflictException extends DomainException {
  readonly reason = 'MIND_MAP_VERSION_CONFLICT';
  readonly category = 'VERSION_CONFLICT' as const;
  constructor() {
    super('The mind map settings were changed by someone else');
  }
}

/** A topic id already used — on this map (a client bug) or elsewhere (never revealed). */
export class TopicAlreadyExistsException extends DomainException {
  readonly reason = 'TOPIC_EXISTS';
  readonly category = 'CONFLICT' as const;
  constructor() {
    super('A topic with this id already exists');
  }
}

/** Also returned when the caller cannot see the board, so boards are not revealed. */
export class MindMapNotFoundException extends DomainException {
  readonly reason = 'BOARD_NOT_FOUND';
  readonly category = 'NOT_FOUND' as const;
  constructor() {
    super('Board not found');
  }
}

/** The board is not a mind map (e.g. a whiteboard). */
export class MindMapWrongBoardKindException extends DomainException {
  readonly reason = 'WRONG_BOARD_KIND';
  readonly category = 'CONFLICT' as const;
  constructor() {
    super('This board is not a mind map');
  }
}

export class MindMapEditDeniedException extends DomainException {
  readonly reason = 'BOARD_PERMISSION_DENIED';
  readonly category = 'FORBIDDEN' as const;
  constructor() {
    super('You are not allowed to edit this board');
  }
}

/** The operation batch names another board than the request path (ruling R2: own copy, same reason as canvas). */
export class BatchBoardMismatchException extends DomainException {
  readonly reason = 'BOARD_MISMATCH';
  readonly category = 'RULE_VIOLATION' as const;
  constructor() {
    super('The operation batch belongs to another board');
  }
}

/** The operation id was already used by another user on this map. */
export class MindMapOperationIdReusedException extends DomainException {
  readonly reason = 'OPERATION_ID_REUSED';
  readonly category = 'CONFLICT' as const;
  constructor() {
    super('This operation id has already been used');
  }
}

/** Only deleted topics can be restored (mirrors canvas `ELEMENT_NOT_DELETED`). */
export class TopicNotDeletedException extends DomainException {
  readonly reason = 'TOPIC_NOT_DELETED';
  readonly category = 'RULE_VIOLATION' as const;
  constructor(readonly topicId: string) {
    super('Only deleted topics can be restored');
  }
}

/** A new topic needs a parent; a move without a parent needs a floating position. */
export class TopicParentRequiredException extends DomainException {
  readonly reason = 'TOPIC_PARENT_REQUIRED';
  readonly category = 'RULE_VIOLATION' as const;
  constructor(readonly topicId: string) {
    super('A topic needs a parent topic');
  }
}

/** The topic image must be a READY asset uploaded to the same board. */
export class TopicAssetNotUsableException extends DomainException {
  readonly reason = 'ASSET_NOT_USABLE';
  readonly category = 'RULE_VIOLATION' as const;
  constructor() {
    super('The image is not available on this mind map');
  }
}

/** The topic of a summary stays under the summary's parent: it cannot be detached or moved to another parent. */
export class SummaryTopicFixedException extends DomainException {
  readonly reason = 'SUMMARY_TOPIC_FIXED';
  readonly category = 'RULE_VIOLATION' as const;
  constructor() {
    super('The topic of a summary cannot be moved to another parent or detached');
  }
}

/** A boundary or summary needs at least one live ordinary child of its parent topic. */
export class RangeInvalidException extends DomainException {
  readonly reason = 'RANGE_INVALID';
  readonly category = 'RULE_VIOLATION' as const;
  constructor(readonly rangeId: string) {
    super('A boundary or summary needs contiguous live children of its parent topic');
  }
}

export class RelationshipLimitExceededException extends DomainException {
  readonly reason = 'RELATIONSHIP_LIMIT_EXCEEDED';
  readonly category = 'RULE_VIOLATION' as const;
  constructor(limit: number) {
    super(`A mind map can have at most ${limit} relationships`);
  }
}

/** Optimistic concurrency: the relationship changed since the client last saw it. */
export class RelationshipVersionConflictException extends DomainException {
  readonly reason = 'RELATIONSHIP_VERSION_CONFLICT';
  readonly category = 'VERSION_CONFLICT' as const;
  constructor(readonly relationshipId: string) {
    super('The relationship was changed by someone else');
  }
}

/** Optimistic concurrency: the boundary or summary changed since the client last saw it. */
export class RangeVersionConflictException extends DomainException {
  readonly reason = 'RANGE_VERSION_CONFLICT';
  readonly category = 'VERSION_CONFLICT' as const;
  constructor(readonly rangeId: string) {
    super('The boundary or summary was changed by someone else');
  }
}

/** A relationship id already used on this map. */
export class RelationshipAlreadyExistsException extends DomainException {
  readonly reason = 'RELATIONSHIP_EXISTS';
  readonly category = 'CONFLICT' as const;
  constructor() {
    super('A relationship with this id already exists');
  }
}

/** A boundary or summary id already used on this map (boundaries and summaries share ids). */
export class RangeAlreadyExistsException extends DomainException {
  readonly reason = 'RANGE_EXISTS';
  readonly category = 'CONFLICT' as const;
  constructor() {
    super('A boundary or summary with this id already exists');
  }
}

export class RelationshipNotDeletedException extends DomainException {
  readonly reason = 'RELATIONSHIP_NOT_DELETED';
  readonly category = 'RULE_VIOLATION' as const;
  constructor(readonly relationshipId: string) {
    super('Only deleted relationships can be restored');
  }
}

export class RangeNotDeletedException extends DomainException {
  readonly reason = 'RANGE_NOT_DELETED';
  readonly category = 'RULE_VIOLATION' as const;
  constructor(readonly rangeId: string) {
    super('Only deleted boundaries and summaries can be restored');
  }
}
