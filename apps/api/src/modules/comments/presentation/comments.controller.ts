import {
  AddCommentRequestSchema,
  CommentThreadStatusSchema,
  CreateCommentThreadRequestSchema,
  type AddCommentRequest,
  type CommentThread,
  type CommentThreadList,
  type CreateCommentThreadRequest,
  type MentionableUser,
  type MentionableUserList,
  type UpdateCommentRequest,
  UpdateCommentRequestSchema,
} from '@board/contracts';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';

import { CurrentAuth, type RequestAuth } from '../../../shared/presentation/http/request-auth';
import { ZodValidationPipe } from '../../../shared/presentation/http/zod-validation.pipe';
import {
  AddCommentReplyCommand,
  type CommentWriteResult,
  CreateCommentThreadCommand,
  DeleteCommentCommand,
  GetBoardCommentThreadsQuery,
  GetCommentThreadQuery,
  GetMentionableUsersQuery,
  MarkThreadSeenCommand,
  ReopenCommentThreadCommand,
  ResolveCommentThreadCommand,
  UpdateCommentCommand,
} from '../application';

const ListQuerySchema = z.object({
  status: z.union([CommentThreadStatusSchema, z.literal('ALL')]).default('ALL'),
});
const MentionableQuerySchema = z.object({ q: z.string().max(100).optional() });
type ListQuery = z.output<typeof ListQuerySchema>;
type MentionableQuery = z.output<typeof MentionableQuerySchema>;

/** Comment threads on whiteboards (spec 13). Route ids are parsed by the handlers: malformed ids are 404. */
@ApiTags('comments')
@ApiCookieAuth()
@Controller()
export class CommentsController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}

  @Get('boards/:boardId/comment-threads')
  @ApiOkResponse({
    description: 'Threads of the board with their comments (`status` OPEN|RESOLVED|ALL).',
  })
  list(
    @CurrentAuth() auth: RequestAuth,
    @Param('boardId') boardId: string,
    @Query(new ZodValidationPipe(ListQuerySchema)) query: ListQuery,
  ): Promise<CommentThreadList> {
    return this.queries.execute<GetBoardCommentThreadsQuery, CommentThreadList>(
      new GetBoardCommentThreadsQuery(auth.userId, boardId, query.status),
    );
  }

  @Post('boards/:boardId/comment-threads')
  @ApiCreatedResponse({ description: 'The new thread with its first comment.' })
  create(
    @CurrentAuth() auth: RequestAuth,
    @Param('boardId') boardId: string,
    @Body(new ZodValidationPipe(CreateCommentThreadRequestSchema)) body: CreateCommentThreadRequest,
  ): Promise<CommentWriteResult> {
    return this.commands.execute(new CreateCommentThreadCommand(auth.userId, boardId, body));
  }

  @Get('boards/:boardId/mentionable-users')
  @ApiOkResponse({ description: 'Up to 20 board viewers matching `q` (requires comment access).' })
  async mentionable(
    @CurrentAuth() auth: RequestAuth,
    @Param('boardId') boardId: string,
    @Query(new ZodValidationPipe(MentionableQuerySchema))
    query: MentionableQuery,
  ): Promise<MentionableUserList> {
    const items = await this.queries.execute<GetMentionableUsersQuery, MentionableUser[]>(
      new GetMentionableUsersQuery(auth.userId, boardId, query.q),
    );
    return { items };
  }

  @Get('comment-threads/:threadId')
  @ApiOkResponse({ description: 'The thread with its comments.' })
  get(
    @CurrentAuth() auth: RequestAuth,
    @Param('threadId') threadId: string,
  ): Promise<CommentThread> {
    return this.queries.execute(new GetCommentThreadQuery(auth.userId, threadId));
  }

  @Post('comment-threads/:threadId/comments')
  @ApiCreatedResponse({ description: 'The thread with the new reply.' })
  reply(
    @CurrentAuth() auth: RequestAuth,
    @Param('threadId') threadId: string,
    @Body(new ZodValidationPipe(AddCommentRequestSchema)) body: AddCommentRequest,
  ): Promise<CommentWriteResult> {
    return this.commands.execute(new AddCommentReplyCommand(auth.userId, threadId, body.body));
  }

  @Post('comment-threads/:threadId/resolve')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ description: 'The resolved thread (no change when already resolved).' })
  resolve(
    @CurrentAuth() auth: RequestAuth,
    @Param('threadId') threadId: string,
  ): Promise<CommentWriteResult> {
    return this.commands.execute(new ResolveCommentThreadCommand(auth.userId, threadId));
  }

  @Post('comment-threads/:threadId/reopen')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ description: 'The reopened thread (no change when already open).' })
  reopen(
    @CurrentAuth() auth: RequestAuth,
    @Param('threadId') threadId: string,
  ): Promise<CommentWriteResult> {
    return this.commands.execute(new ReopenCommentThreadCommand(auth.userId, threadId));
  }

  @Post('comment-threads/:threadId/seen')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({
    description: "The caller's notifications about the thread are marked read.",
  })
  async seen(@CurrentAuth() auth: RequestAuth, @Param('threadId') threadId: string): Promise<void> {
    await this.commands.execute(new MarkThreadSeenCommand(auth.userId, threadId));
  }

  @Patch('comments/:commentId')
  @ApiOkResponse({ description: 'The thread with the edited comment (author only).' })
  edit(
    @CurrentAuth() auth: RequestAuth,
    @Param('commentId') commentId: string,
    @Body(new ZodValidationPipe(UpdateCommentRequestSchema)) body: UpdateCommentRequest,
  ): Promise<CommentWriteResult> {
    return this.commands.execute(new UpdateCommentCommand(auth.userId, commentId, body.body));
  }

  @Delete('comments/:commentId')
  @ApiOkResponse({
    description:
      'The thread with the comment as a placeholder, or 204 when the thread was deleted.',
  })
  async remove(
    @CurrentAuth() auth: RequestAuth,
    @Param('commentId') commentId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<CommentThread | undefined> {
    const thread = await this.commands.execute<DeleteCommentCommand, CommentWriteResult>(
      new DeleteCommentCommand(auth.userId, commentId),
    );
    if (thread) return thread;
    res.status(HttpStatus.NO_CONTENT);
    return undefined;
  }
}
