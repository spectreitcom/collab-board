import type { CommentThread as CommentThreadView } from '@board/contracts';
import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';

import {
  CLOCK,
  type Clock,
  NOTIFICATION_INBOX,
  type NotificationInbox,
} from '../../../shared/application';
import {
  CommentId,
  CommentNotFoundException,
  COMMENT_THREAD_READ_MODEL,
  CommentThread,
  CommentThreadId,
  CommentThreadNotFoundException,
  type CommentThreadReadModel,
} from '../domain';
import { CommentAccess } from './comment-access';
import { CommentWriter } from './comment-writer';

/** Every write returns the whole thread, or null when it was deleted with its last comment. */
export type CommentWriteResult = CommentThreadView | null;

const commentNotFound = (): CommentNotFoundException => new CommentNotFoundException();
const threadNotFound = (): CommentThreadNotFoundException => new CommentThreadNotFoundException();

export class CreateCommentThreadCommand {
  constructor(
    readonly userId: string,
    readonly boardId: string,
    readonly input: { elementId?: string; x: number; y: number; body: string },
  ) {}
}

@CommandHandler(CreateCommentThreadCommand)
export class CreateCommentThreadHandler implements ICommandHandler<
  CreateCommentThreadCommand,
  CommentWriteResult
> {
  constructor(
    private readonly access: CommentAccess,
    private readonly writer: CommentWriter,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  execute({ userId, boardId, input }: CreateCommentThreadCommand): Promise<CommentWriteResult> {
    return this.writer.transact(async () => {
      const board = await this.access.require(boardId, userId, 'comment');
      const { body, mentionIds } = await this.writer.sanitize(board.boardId, input.body);
      const thread = CommentThread.create({
        id: CommentThreadId.generate(),
        boardId: board.boardId,
        elementId: input.elementId ?? null,
        x: input.x,
        y: input.y,
        authorId: userId,
        commentId: CommentId.generate(),
        body,
        mentionIds,
        now: this.clock.now(),
      });
      return this.writer.commit(thread);
    });
  }
}

export class AddCommentReplyCommand {
  constructor(
    readonly userId: string,
    readonly threadId: string,
    readonly body: string,
  ) {}
}

@CommandHandler(AddCommentReplyCommand)
export class AddCommentReplyHandler implements ICommandHandler<
  AddCommentReplyCommand,
  CommentWriteResult
> {
  constructor(
    private readonly access: CommentAccess,
    private readonly writer: CommentWriter,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  execute({ userId, threadId, body }: AddCommentReplyCommand): Promise<CommentWriteResult> {
    return this.writer.transact(async () => {
      const thread = await this.writer.loadThread(threadId);
      await this.access.require(thread.boardId, userId, 'comment', threadNotFound);
      const clean = await this.writer.sanitize(thread.boardId, body);
      thread.reply(CommentId.generate(), userId, clean.body, clean.mentionIds, this.clock.now());
      return this.writer.commit(thread);
    });
  }
}

export class UpdateCommentCommand {
  constructor(
    readonly userId: string,
    readonly commentId: string,
    readonly body: string,
  ) {}
}

@CommandHandler(UpdateCommentCommand)
export class UpdateCommentHandler implements ICommandHandler<
  UpdateCommentCommand,
  CommentWriteResult
> {
  constructor(
    private readonly access: CommentAccess,
    private readonly writer: CommentWriter,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  execute({ userId, commentId, body }: UpdateCommentCommand): Promise<CommentWriteResult> {
    return this.writer.transact(async () => {
      const thread = await this.writer.loadThreadOfComment(commentId);
      await this.access.require(thread.boardId, userId, 'comment', commentNotFound);
      const clean = await this.writer.sanitize(thread.boardId, body);
      thread.editComment(commentId, userId, clean.body, clean.mentionIds, this.clock.now());
      return this.writer.commit(thread);
    });
  }
}

export class DeleteCommentCommand {
  constructor(
    readonly userId: string,
    readonly commentId: string,
  ) {}
}

/** The author or a board manager deletes a comment; deleting the last live comment removes the thread (null). */
@CommandHandler(DeleteCommentCommand)
export class DeleteCommentHandler implements ICommandHandler<
  DeleteCommentCommand,
  CommentWriteResult
> {
  constructor(
    private readonly access: CommentAccess,
    private readonly writer: CommentWriter,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  execute({ userId, commentId }: DeleteCommentCommand): Promise<CommentWriteResult> {
    return this.writer.transact(async () => {
      const thread = await this.writer.loadThreadOfComment(commentId);
      const board = await this.access.require(thread.boardId, userId, 'comment', commentNotFound);
      const result = thread.deleteComment(commentId, userId, board.canManage, this.clock.now());
      return this.writer.commit(thread, result === 'thread-deleted');
    });
  }
}

export class ResolveCommentThreadCommand {
  constructor(
    readonly userId: string,
    readonly threadId: string,
  ) {}
}

@CommandHandler(ResolveCommentThreadCommand)
export class ResolveCommentThreadHandler implements ICommandHandler<
  ResolveCommentThreadCommand,
  CommentWriteResult
> {
  constructor(
    private readonly access: CommentAccess,
    private readonly writer: CommentWriter,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  execute({ userId, threadId }: ResolveCommentThreadCommand): Promise<CommentWriteResult> {
    return this.writer.transact(async () => {
      const thread = await this.writer.loadThread(threadId);
      await this.access.require(thread.boardId, userId, 'comment', threadNotFound);
      thread.resolve(userId, this.clock.now());
      return this.writer.commit(thread);
    });
  }
}

export class ReopenCommentThreadCommand {
  constructor(
    readonly userId: string,
    readonly threadId: string,
  ) {}
}

@CommandHandler(ReopenCommentThreadCommand)
export class ReopenCommentThreadHandler implements ICommandHandler<
  ReopenCommentThreadCommand,
  CommentWriteResult
> {
  constructor(
    private readonly access: CommentAccess,
    private readonly writer: CommentWriter,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  execute({ userId, threadId }: ReopenCommentThreadCommand): Promise<CommentWriteResult> {
    return this.writer.transact(async () => {
      const thread = await this.writer.loadThread(threadId);
      await this.access.require(thread.boardId, userId, 'comment', threadNotFound);
      thread.reopen(this.clock.now());
      return this.writer.commit(thread);
    });
  }
}

export class MarkThreadSeenCommand {
  constructor(
    readonly userId: string,
    readonly threadId: string,
  ) {}
}

/** The user opened the thread: their notifications about it are read. Needs only view access. */
@CommandHandler(MarkThreadSeenCommand)
export class MarkThreadSeenHandler implements ICommandHandler<MarkThreadSeenCommand, void> {
  constructor(
    private readonly access: CommentAccess,
    @Inject(COMMENT_THREAD_READ_MODEL) private readonly readModel: CommentThreadReadModel,
    @Inject(NOTIFICATION_INBOX) private readonly inbox: NotificationInbox,
  ) {}

  async execute({ userId, threadId }: MarkThreadSeenCommand): Promise<void> {
    const id = CommentThreadId.parse(threadId);
    const thread = id ? await this.readModel.get(id) : null;
    if (!thread) throw new CommentThreadNotFoundException();
    await this.access.require(thread.boardId, userId, 'view', threadNotFound);
    await this.inbox.markSubjectRead(userId, thread.id);
  }
}
