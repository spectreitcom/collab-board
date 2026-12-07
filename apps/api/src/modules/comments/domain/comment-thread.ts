import { AggregateRoot, type Brand, idType } from '../../../shared/domain';
import { Comment, type CommentProps, normalizeCommentBody } from './comment';
import {
  CommentAdded,
  CommentEdited,
  CommentThreadCreated,
  CommentThreadDeleted,
  CommentThreadReopened,
  CommentThreadResolved,
} from './comment.events';
import {
  CommentDeleteForbiddenException,
  CommentEditForbiddenException,
  CommentNotFoundException,
} from './comment.exceptions';

export type CommentThreadId = Brand<string, 'CommentThreadId'>;
export const CommentThreadId = idType<'CommentThreadId'>();

export type CommentThreadStatus = 'OPEN' | 'RESOLVED';

export interface CommentThreadProps {
  id: string;
  boardId: string;
  elementId: string | null;
  x: number;
  y: number;
  detachedX: number | null;
  detachedY: number | null;
  status: CommentThreadStatus;
  createdBy: string;
  createdAt: Date;
  resolvedAt: Date | null;
  resolvedBy: string | null;
  /** Version the thread was loaded with; the repository checks it and increments it on save. */
  version: number;
}

export type DeleteCommentResult = 'thread-deleted' | 'comment-deleted';

/**
 * A discussion pinned to a board element or point, with its comments (aggregate root).
 * Mention ids passed in are already filtered to users who can view the board (application layer).
 */
export class CommentThread extends AggregateRoot<string> {
  private props: CommentThreadProps;
  private commentList: Comment[];

  private constructor(props: CommentThreadProps, comments: Comment[]) {
    super(props.id);
    this.props = props;
    this.commentList = comments;
  }

  static create(input: {
    id: string;
    boardId: string;
    elementId: string | null;
    x: number;
    y: number;
    authorId: string;
    commentId: string;
    body: string;
    mentionIds: readonly string[];
    now: Date;
  }): CommentThread {
    const body = normalizeCommentBody(input.body);
    const thread = new CommentThread(
      {
        id: input.id,
        boardId: input.boardId,
        elementId: input.elementId,
        x: input.x,
        y: input.y,
        detachedX: null,
        detachedY: null,
        status: 'OPEN',
        createdBy: input.authorId,
        createdAt: input.now,
        resolvedAt: null,
        resolvedBy: null,
        version: 1,
      },
      [],
    );
    thread.raise(new CommentThreadCreated(input.id, input.boardId, input.authorId, input.now));
    thread.append(input.commentId, input.authorId, body, input.mentionIds, input.now, false);
    return thread;
  }

  /** Rebuilds a persisted thread; raises no events. */
  static restore(props: CommentThreadProps, comments: readonly CommentProps[]): CommentThread {
    return new CommentThread(
      { ...props },
      comments.map((c) => new Comment({ ...c, mentionIds: [...c.mentionIds] })),
    );
  }

  get boardId(): string {
    return this.props.boardId;
  }
  get elementId(): string | null {
    return this.props.elementId;
  }
  get x(): number {
    return this.props.x;
  }
  get y(): number {
    return this.props.y;
  }
  get detachedX(): number | null {
    return this.props.detachedX;
  }
  get detachedY(): number | null {
    return this.props.detachedY;
  }
  get status(): CommentThreadStatus {
    return this.props.status;
  }
  get createdBy(): string {
    return this.props.createdBy;
  }
  get createdAt(): Date {
    return this.props.createdAt;
  }
  get resolvedAt(): Date | null {
    return this.props.resolvedAt;
  }
  get resolvedBy(): string | null {
    return this.props.resolvedBy;
  }
  get version(): number {
    return this.props.version;
  }
  get comments(): readonly Comment[] {
    return this.commentList;
  }

  reply(
    commentId: string,
    authorId: string,
    body: string,
    mentionIds: readonly string[],
    now: Date,
  ): Comment {
    return this.append(commentId, authorId, normalizeCommentBody(body), mentionIds, now, true);
  }

  editComment(
    commentId: string,
    actorId: string,
    body: string,
    mentionIds: readonly string[],
    now: Date,
  ): { newlyMentioned: string[] } {
    const comment = this.find(commentId);
    if (comment.isDeleted) throw new CommentNotFoundException();
    if (comment.authorId !== actorId) throw new CommentEditForbiddenException();
    const normalized = normalizeCommentBody(body);
    const previous = new Set(comment.props.mentionIds);
    const next = unique(mentionIds);
    const newlyMentioned = next.filter((id) => !previous.has(id));
    comment.props.body = normalized;
    comment.props.mentionIds = next;
    comment.props.editedAt = now;
    this.raise(
      new CommentEdited(
        this.id,
        this.props.boardId,
        commentId,
        actorId,
        newlyMentioned,
        normalized,
        now,
      ),
    );
    return { newlyMentioned };
  }

  /**
   * Deleting the last live comment removes the whole thread; otherwise the comment becomes a
   * placeholder (soft-deleted) so replies keep their context.
   */
  deleteComment(
    commentId: string,
    actorId: string,
    canManage: boolean,
    now: Date,
  ): DeleteCommentResult {
    const comment = this.find(commentId);
    if (comment.isDeleted) throw new CommentNotFoundException();
    if (comment.authorId !== actorId && !canManage) throw new CommentDeleteForbiddenException();
    const othersLive = this.commentList.some((c) => c !== comment && !c.isDeleted);
    if (!othersLive) {
      this.raise(new CommentThreadDeleted(this.id, this.props.boardId, now));
      return 'thread-deleted';
    }
    comment.props.deletedAt = now;
    comment.props.body = '';
    comment.props.mentionIds = [];
    return 'comment-deleted';
  }

  resolve(actorId: string, now: Date): void {
    if (this.props.status === 'RESOLVED') return;
    this.props.status = 'RESOLVED';
    this.props.resolvedAt = now;
    this.props.resolvedBy = actorId;
    this.raise(new CommentThreadResolved(this.id, this.props.boardId, actorId, now));
  }

  reopen(now: Date): void {
    if (this.props.status === 'OPEN') return;
    this.props.status = 'OPEN';
    this.props.resolvedAt = null;
    this.props.resolvedBy = null;
    this.raise(new CommentThreadReopened(this.id, this.props.boardId, now));
  }

  /** The element was deleted: remember where it was so the pin can be shown at that spot. */
  detach(x: number, y: number): void {
    this.props.detachedX = x;
    this.props.detachedY = y;
  }

  /** The element was restored. */
  reattach(): void {
    this.props.detachedX = null;
    this.props.detachedY = null;
  }

  /** The creator plus authors of comments that are not deleted; they get reply notifications. */
  participants(): string[] {
    return unique([
      this.props.createdBy,
      ...this.commentList.filter((c) => !c.isDeleted).map((c) => c.authorId),
    ]);
  }

  private append(
    commentId: string,
    authorId: string,
    body: string,
    mentionIds: readonly string[],
    now: Date,
    isReply: boolean,
  ): Comment {
    const mentions = unique(mentionIds);
    const comment = new Comment({
      id: commentId,
      authorId,
      body,
      mentionIds: mentions,
      createdAt: now,
      editedAt: null,
      deletedAt: null,
    });
    this.commentList.push(comment);
    this.raise(
      new CommentAdded(
        this.id,
        this.props.boardId,
        commentId,
        authorId,
        isReply,
        mentions,
        this.participants(),
        body,
        now,
      ),
    );
    return comment;
  }

  private find(commentId: string): Comment {
    const comment = this.commentList.find((c) => c.id === commentId);
    if (!comment) throw new CommentNotFoundException();
    return comment;
  }
}

function unique(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}
