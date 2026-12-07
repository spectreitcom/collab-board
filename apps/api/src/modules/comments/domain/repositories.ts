import type {
  CommentThread as CommentThreadView,
  CommentThreadStatus as StatusView,
} from '@board/contracts';

import type { CommentThread } from './comment-thread';

export const COMMENT_THREAD_REPOSITORY = Symbol('CommentThreadRepository');
export interface CommentThreadRepository {
  findById(id: string): Promise<CommentThread | null>;
  findByCommentId(commentId: string): Promise<CommentThread | null>;
  /** Upserts the thread and its comments; optimistic on `version` (throws a version conflict when stale). */
  save(thread: CommentThread): Promise<void>;
  /** Deletes the thread and its comments; optimistic on `version` like `save`. */
  delete(thread: CommentThread): Promise<void>;
  /** Threads of the board attached to any of the elements. */
  findAttachedTo(boardId: string, elementIds: readonly string[]): Promise<CommentThread[]>;
}

export const COMMENT_THREAD_READ_MODEL = Symbol('CommentThreadReadModel');
export interface CommentThreadReadModel {
  /** Threads of the board (oldest first) with author and mention display names resolved in one batch. */
  listByBoard(boardId: string, status: StatusView | 'ALL'): Promise<CommentThreadView[]>;
  get(threadId: string): Promise<CommentThreadView | null>;
}
