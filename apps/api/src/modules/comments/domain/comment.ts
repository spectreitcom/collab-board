import { COMMENT_BODY_MAX_LENGTH } from '@board/contracts';

import { InvalidCommentBodyException } from './comment.exceptions';

export interface CommentProps {
  id: string;
  authorId: string;
  /** Cleared when the comment is soft-deleted. */
  body: string;
  /** Mentioned users (already filtered to board viewers); cleared on deletion. */
  mentionIds: string[];
  createdAt: Date;
  editedAt: Date | null;
  deletedAt: Date | null;
}

/** Trims the body and enforces 1-5000 characters. */
export function normalizeCommentBody(body: string): string {
  const trimmed = body.trim();
  if (trimmed.length < 1) throw new InvalidCommentBodyException('Comment cannot be empty');
  if (trimmed.length > COMMENT_BODY_MAX_LENGTH)
    throw new InvalidCommentBodyException(
      `Comment cannot be longer than ${COMMENT_BODY_MAX_LENGTH} characters`,
    );
  return trimmed;
}

/** A comment inside a thread aggregate; mutated only through `CommentThread`. */
export class Comment {
  constructor(readonly props: CommentProps) {}

  get id(): string {
    return this.props.id;
  }
  get authorId(): string {
    return this.props.authorId;
  }
  get body(): string {
    return this.props.body;
  }
  get mentionIds(): readonly string[] {
    return this.props.mentionIds;
  }
  get createdAt(): Date {
    return this.props.createdAt;
  }
  get editedAt(): Date | null {
    return this.props.editedAt;
  }
  get deletedAt(): Date | null {
    return this.props.deletedAt;
  }
  get isDeleted(): boolean {
    return this.props.deletedAt !== null;
  }
}
