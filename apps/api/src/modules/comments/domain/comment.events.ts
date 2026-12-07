import type { OutboxableDomainEvent } from '../../../shared/application/outbox';

abstract class CommentThreadEvent implements OutboxableDomainEvent {
  abstract readonly eventName: string;
  readonly aggregateType = 'CommentThread';
  constructor(
    readonly threadId: string,
    readonly boardId: string,
    readonly occurredAt: Date,
  ) {}
  get aggregateId(): string {
    return this.threadId;
  }
}

export class CommentThreadCreated extends CommentThreadEvent {
  readonly eventName = 'comments.comment-thread-created';
  constructor(
    threadId: string,
    boardId: string,
    readonly actorId: string,
    occurredAt: Date,
  ) {
    super(threadId, boardId, occurredAt);
  }
}

export class CommentAdded extends CommentThreadEvent {
  readonly eventName = 'comments.comment-added';
  constructor(
    threadId: string,
    boardId: string,
    readonly commentId: string,
    readonly actorId: string,
    readonly isReply: boolean,
    /** Already filtered to users who can view the board. */
    readonly mentionedUserIds: string[],
    /** Thread creator and authors of live comments (includes the actor). */
    readonly participantIds: string[],
    /** Body with the mention tokens left in; consumers build the excerpt from it. */
    readonly excerptSource: string,
    occurredAt: Date,
  ) {
    super(threadId, boardId, occurredAt);
  }
}

export class CommentEdited extends CommentThreadEvent {
  readonly eventName = 'comments.comment-edited';
  constructor(
    threadId: string,
    boardId: string,
    readonly commentId: string,
    readonly actorId: string,
    /** Mentions that were not in the previous body. */
    readonly newlyMentioned: string[],
    readonly excerptSource: string,
    occurredAt: Date,
  ) {
    super(threadId, boardId, occurredAt);
  }
}

export class CommentThreadResolved extends CommentThreadEvent {
  readonly eventName = 'comments.comment-thread-resolved';
  constructor(
    threadId: string,
    boardId: string,
    readonly actorId: string,
    occurredAt: Date,
  ) {
    super(threadId, boardId, occurredAt);
  }
}

export class CommentThreadReopened extends CommentThreadEvent {
  readonly eventName = 'comments.comment-thread-reopened';
}

export class CommentThreadDeleted extends CommentThreadEvent {
  readonly eventName = 'comments.comment-thread-deleted';
}
