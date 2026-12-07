import type { CommentThread, CommentThreadList, MentionableUser } from '@board/contracts';
import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';

import {
  BOARD_DIRECTORY,
  type BoardDirectory,
  USER_DIRECTORY,
  type UserDirectory,
} from '../../../shared/application';
import {
  COMMENT_THREAD_READ_MODEL,
  CommentThreadId,
  CommentThreadNotFoundException,
  type CommentThreadReadModel,
} from '../domain';
import { CommentAccess } from './comment-access';

const MENTIONABLE_LIMIT = 20;

export class GetBoardCommentThreadsQuery {
  constructor(
    readonly userId: string,
    readonly boardId: string,
    readonly status: 'OPEN' | 'RESOLVED' | 'ALL' = 'ALL',
  ) {}
}

@QueryHandler(GetBoardCommentThreadsQuery)
export class GetBoardCommentThreadsHandler implements IQueryHandler<
  GetBoardCommentThreadsQuery,
  CommentThreadList
> {
  constructor(
    private readonly access: CommentAccess,
    @Inject(COMMENT_THREAD_READ_MODEL) private readonly readModel: CommentThreadReadModel,
  ) {}

  async execute({
    userId,
    boardId,
    status,
  }: GetBoardCommentThreadsQuery): Promise<CommentThreadList> {
    const board = await this.access.require(boardId, userId, 'view');
    return { items: await this.readModel.listByBoard(board.boardId, status) };
  }
}

export class GetCommentThreadQuery {
  constructor(
    readonly userId: string,
    readonly threadId: string,
  ) {}
}

@QueryHandler(GetCommentThreadQuery)
export class GetCommentThreadHandler implements IQueryHandler<
  GetCommentThreadQuery,
  CommentThread
> {
  constructor(
    private readonly access: CommentAccess,
    @Inject(COMMENT_THREAD_READ_MODEL) private readonly readModel: CommentThreadReadModel,
  ) {}

  async execute({ userId, threadId }: GetCommentThreadQuery): Promise<CommentThread> {
    const id = CommentThreadId.parse(threadId);
    const thread = id ? await this.readModel.get(id) : null;
    if (!thread) throw new CommentThreadNotFoundException();
    await this.access.require(
      thread.boardId,
      userId,
      'view',
      () => new CommentThreadNotFoundException(),
    );
    return thread;
  }
}

/**
 * System read for realtime broadcasts (no user access check: the board room is already authorized). Returns the full
 * thread, or null when it no longer exists.
 */
export class GetCommentThreadForBroadcastQuery {
  constructor(readonly threadId: string) {}
}

@QueryHandler(GetCommentThreadForBroadcastQuery)
export class GetCommentThreadForBroadcastHandler implements IQueryHandler<
  GetCommentThreadForBroadcastQuery,
  CommentThread | null
> {
  constructor(
    @Inject(COMMENT_THREAD_READ_MODEL) private readonly readModel: CommentThreadReadModel,
  ) {}

  async execute({ threadId }: GetCommentThreadForBroadcastQuery): Promise<CommentThread | null> {
    const id = CommentThreadId.parse(threadId);
    return id ? await this.readModel.get(id) : null;
  }
}

export class GetMentionableUsersQuery {
  constructor(
    readonly userId: string,
    readonly boardId: string,
    readonly q?: string,
  ) {}
}

/** Board viewers whose name or e-mail contains `q`, by name, at most 20. Needs comment access (not a VIEWER). */
@QueryHandler(GetMentionableUsersQuery)
export class GetMentionableUsersHandler implements IQueryHandler<
  GetMentionableUsersQuery,
  MentionableUser[]
> {
  constructor(
    private readonly access: CommentAccess,
    @Inject(BOARD_DIRECTORY) private readonly boards: BoardDirectory,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  async execute({ userId, boardId, q }: GetMentionableUsersQuery): Promise<MentionableUser[]> {
    const board = await this.access.require(boardId, userId, 'comment');
    const needle = q?.trim().toLowerCase() ?? '';
    const found = await this.users.findByIds(await this.boards.viewers(board.boardId));
    return found
      .filter(
        (u) =>
          needle === '' ||
          u.displayName.toLowerCase().includes(needle) ||
          u.email.toLowerCase().includes(needle),
      )
      .sort((a, b) => a.displayName.localeCompare(b.displayName) || a.id.localeCompare(b.id))
      .slice(0, MENTIONABLE_LIMIT)
      .map((u) => ({ id: u.id, displayName: u.displayName, email: u.email }));
  }
}
