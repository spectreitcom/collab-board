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

/** Archived boards (and boards the caller can only view) cannot be changed. */
export class BoardReadOnlyException extends DomainException {
  readonly reason = 'BOARD_READ_ONLY';
  readonly category = 'RULE_VIOLATION' as const;
  constructor() {
    super('This board is read-only');
  }
}
