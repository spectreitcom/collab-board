import { Module } from '@nestjs/common';

import { BoardsModule } from '../boards/boards.module';
import { IdentityModule } from '../identity/identity.module';
import { NotificationsModule } from '../notifications/notifications.module';
import {
  AddCommentReplyHandler,
  CommentAccess,
  CommentWriter,
  CreateCommentThreadHandler,
  DeleteCommentHandler,
  DetachThreadsOfDeletedElements,
  GetBoardCommentThreadsHandler,
  GetCommentThreadForBroadcastHandler,
  GetCommentThreadHandler,
  GetMentionableUsersHandler,
  MarkThreadSeenHandler,
  ReopenCommentThreadHandler,
  ResolveCommentThreadHandler,
  UpdateCommentHandler,
} from './application';
import { COMMENT_THREAD_READ_MODEL, COMMENT_THREAD_REPOSITORY } from './domain';
import { PrismaCommentThreadReadModel } from './infrastructure/prisma-comment-thread.read-model';
import { PrismaCommentThreadRepository } from './infrastructure/prisma-comment-thread.repository';
import { CommentsController } from './presentation/comments.controller';

/** Comments bounded context (spec section 13): threads pinned to whiteboard elements, replies and mentions. */
@Module({
  imports: [BoardsModule, IdentityModule, NotificationsModule],
  controllers: [CommentsController],
  providers: [
    { provide: COMMENT_THREAD_REPOSITORY, useClass: PrismaCommentThreadRepository },
    { provide: COMMENT_THREAD_READ_MODEL, useClass: PrismaCommentThreadReadModel },
    CommentAccess,
    CommentWriter,
    CreateCommentThreadHandler,
    AddCommentReplyHandler,
    UpdateCommentHandler,
    DeleteCommentHandler,
    ResolveCommentThreadHandler,
    ReopenCommentThreadHandler,
    MarkThreadSeenHandler,
    GetBoardCommentThreadsHandler,
    GetCommentThreadHandler,
    GetCommentThreadForBroadcastHandler,
    GetMentionableUsersHandler,
    DetachThreadsOfDeletedElements,
  ],
})
export class CommentsModule {}
