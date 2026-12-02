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
