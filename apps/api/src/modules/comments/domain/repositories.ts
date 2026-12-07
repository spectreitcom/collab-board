import type { CommentThread } from './comment-thread';

export const COMMENT_THREAD_REPOSITORY = Symbol('CommentThreadRepository');
export interface CommentThreadRepository {
  findById(id: string): Promise<CommentThread | null>;
  /** Upserts the thread and its comments; optimistic on `version` (throws a version conflict when stale). */
  save(thread: CommentThread): Promise<void>;
  delete(id: string): Promise<void>;
  /** Threads of the board attached to any of the elements. */
  findAttachedTo(boardId: string, elementIds: readonly string[]): Promise<CommentThread[]>;
}
