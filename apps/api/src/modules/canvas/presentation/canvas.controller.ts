import {
  type BoardOperationRequest,
  BoardOperationRequestSchema,
  type BoardOperationResult,
  type CanvasChangesQuery,
  CanvasChangesQuerySchema,
  type CanvasChangesResponse,
  type CanvasSnapshot,
  MAX_OPERATIONS_PAGE,
  MAX_OPERATIONS_PER_BATCH,
} from '@board/contracts';
import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import {
  ApiBody,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiOkResponse,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';

import { CurrentAuth, type RequestAuth } from '../../../shared/presentation/http/request-auth';
import { ZodValidationPipe } from '../../../shared/presentation/http/zod-validation.pipe';
import {
  ApplyBoardOperationsCommand,
  GetCanvasChangesQuery,
  GetCanvasSnapshotQuery,
} from '../application';

/** Canvas REST API (spec 20). WebSocket becomes the primary editing transport in Phase 6, with the same handlers. */
@ApiTags('canvas')
@ApiCookieAuth()
@Controller('boards/:boardId')
export class CanvasController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}

  @Get('canvas')
  @ApiOkResponse({
    description:
      'Snapshot: live elements at one revision (`CanvasSnapshot` in `@board/contracts`). Revisions are decimal strings.',
  })
  snapshot(
    @CurrentAuth() auth: RequestAuth,
    @Param('boardId') boardId: string,
  ): Promise<CanvasSnapshot> {
    return this.queries.execute<GetCanvasSnapshotQuery, CanvasSnapshot>(
      new GetCanvasSnapshotQuery(auth.userId, boardId),
    );
  }

  @Get('operations')
  @ApiQuery({ name: 'afterRevision', type: String, example: '0' })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: MAX_OPERATIONS_PAGE })
  @ApiOkResponse({
    description: 'Committed operation batches after `afterRevision`, in revision order.',
  })
  changes(
    @CurrentAuth() auth: RequestAuth,
    @Param('boardId') boardId: string,
    @Query(new ZodValidationPipe(CanvasChangesQuerySchema)) query: CanvasChangesQuery,
  ): Promise<CanvasChangesResponse> {
    return this.queries.execute<GetCanvasChangesQuery, CanvasChangesResponse>(
      new GetCanvasChangesQuery(auth.userId, boardId, BigInt(query.afterRevision), query.limit),
    );
  }

  @Post('operations')
  @HttpCode(HttpStatus.OK)
  @ApiBody({
    description: `A \`BoardOperationRequest\` (see \`@board/contracts\`): up to ${MAX_OPERATIONS_PER_BATCH} element operations applied atomically.`,
    schema: { type: 'object' },
  })
  @ApiOkResponse({
    description:
      'Committed (or already committed — `duplicate: true`) batch: new revision and affected element states.',
  })
  @ApiConflictResponse({
    description:
      '`VERSION_CONFLICT`: nothing was applied; `conflicts` holds the authoritative element states.',
  })
  apply(
    @CurrentAuth() auth: RequestAuth,
    @Param('boardId') boardId: string,
    @Body(new ZodValidationPipe(BoardOperationRequestSchema)) batch: BoardOperationRequest,
  ): Promise<BoardOperationResult> {
    return this.commands.execute<ApplyBoardOperationsCommand, BoardOperationResult>(
      new ApplyBoardOperationsCommand(auth.userId, boardId, batch),
    );
  }
}
