import { DomainException } from '../../../shared/domain';

export class CommentThreadNotFoundException extends DomainException {
  readonly reason = 'COMMENT_THREAD_NOT_FOUND';
  readonly category = 'NOT_FOUND' as const;
  constructor() {
    super('Comment thread not found');
  }
}

export class CommentNotFoundException extends DomainException {
  readonly reason = 'COMMENT_NOT_FOUND';
  readonly category = 'NOT_FOUND' as const;
  constructor() {
    super('Comment not found');
  }
}

export class CommentEditForbiddenException extends DomainException {
  readonly reason = 'FORBIDDEN';
  readonly category = 'FORBIDDEN' as const;
  constructor() {
    super('Only the author can edit a comment');
  }
}

export class CommentDeleteForbiddenException extends DomainException {
  readonly reason = 'FORBIDDEN';
  readonly category = 'FORBIDDEN' as const;
  constructor() {
    super('Only the author or a board manager can delete a comment');
  }
}

export class InvalidCommentBodyException extends DomainException {
  readonly reason = 'INVALID_COMMENT_BODY';
  readonly category = 'RULE_VIOLATION' as const;
  constructor(message: string) {
    super(message);
  }
}

/** Only whiteboards support comments (no board kind other than WHITEBOARD). */
export class CommentsNotSupportedException extends DomainException {
  readonly reason = 'COMMENTS_NOT_SUPPORTED';
  readonly category = 'RULE_VIOLATION' as const;
  constructor() {
    super('Comments are not supported on this board');
  }
}

/** Archived boards are read-only for everyone (403); callers who merely lack comment rights get `FORBIDDEN`. */
export class BoardReadOnlyException extends DomainException {
  readonly reason = 'BOARD_READ_ONLY';
  readonly category = 'FORBIDDEN' as const;
  constructor() {
    super('This board is read-only');
  }
}

/** The caller cannot see the board (same answer as the Boards module: no existence leak). */
export class BoardNotFoundException extends DomainException {
  readonly reason = 'BOARD_NOT_FOUND';
  readonly category = 'NOT_FOUND' as const;
  constructor() {
    super('Board not found');
  }
}

/** The caller can see the board but may not comment on it (a VIEWER). */
export class CommentPermissionDeniedException extends DomainException {
  readonly reason = 'FORBIDDEN';
  readonly category = 'FORBIDDEN' as const;
  constructor() {
    super('You are not allowed to comment on this board');
  }
}

/** Another request changed the thread between load and save (surfaces as 409 once the handler's retries run out). */
export class CommentThreadVersionConflictException extends DomainException {
  readonly reason = 'COMMENT_THREAD_VERSION_CONFLICT';
  readonly category = 'VERSION_CONFLICT' as const;
  constructor(readonly currentVersion: number) {
    super('The thread was changed by someone else; reload and try again');
  }
}
