import {
  MAX_MINDMAP_OPERATIONS_PER_BATCH,
  MAX_OPERATIONS_PAGE,
  type MindMapChangesQuery,
  MindMapChangesQuerySchema,
  type MindMapChangesResponse,
  type MindMapOperationRequest,
  MindMapOperationRequestSchema,
  type MindMapOperationResult,
  type MindMapSnapshot,
  type MindMapViewState,
  type SaveMindMapViewStateRequest,
  SaveMindMapViewStateRequestSchema,
} from '@board/contracts';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import {
  ApiBody,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';

import { CurrentAuth, type RequestAuth } from '../../../shared/presentation/http/request-auth';
import { ZodValidationPipe } from '../../../shared/presentation/http/zod-validation.pipe';
import {
  ApplyMindMapOperationsCommand,
  GetMindMapChangesQuery,
  GetMindMapSnapshotQuery,
  GetMindMapViewStateQuery,
  SaveMindMapViewStateCommand,
} from '../application';

/** Mind map REST API. Authorization follows the board, which must be of kind MIND_MAP. */
@ApiTags('mindmaps')
@ApiCookieAuth()
@Controller('boards/:boardId/mindmap')
export class MindMapsController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}

  @Get()
  @ApiOkResponse({
    description: 'Snapshot: live topics and settings at one revision (`MindMapSnapshot`).',
  })
  snapshot(
    @CurrentAuth() auth: RequestAuth,
    @Param('boardId') boardId: string,
  ): Promise<MindMapSnapshot> {
    return this.queries.execute<GetMindMapSnapshotQuery, MindMapSnapshot>(
      new GetMindMapSnapshotQuery(auth.userId, boardId),
    );
  }

  @Post('operations')
  @HttpCode(HttpStatus.OK)
  @ApiBody({
    description: `A \`MindMapOperationRequest\` (see \`@board/contracts\`): up to ${MAX_MINDMAP_OPERATIONS_PER_BATCH} operations applied atomically.`,
    schema: { type: 'object' },
  })
  @ApiOkResponse({
    description:
      'Committed (or already committed, `duplicate: true`) batch (`MindMapOperationResult`).',
  })
  @ApiConflictResponse({
    description:
      '`VERSION_CONFLICT`: nothing was applied; `conflicts` holds the authoritative states (`MindMapConflictResponse`).',
  })
  apply(
    @CurrentAuth() auth: RequestAuth,
    @Param('boardId') boardId: string,
    @Body(new ZodValidationPipe(MindMapOperationRequestSchema)) batch: MindMapOperationRequest,
  ): Promise<MindMapOperationResult> {
    return this.commands.execute<ApplyMindMapOperationsCommand, MindMapOperationResult>(
      new ApplyMindMapOperationsCommand(auth.userId, boardId, batch),
    );
  }

  @Get('changes')
  @ApiQuery({ name: 'afterRevision', type: String, example: '0' })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: MAX_OPERATIONS_PAGE })
  @ApiOkResponse({ description: 'Committed batches after `afterRevision`, in revision order.' })
  changes(
    @CurrentAuth() auth: RequestAuth,
    @Param('boardId') boardId: string,
    @Query(new ZodValidationPipe(MindMapChangesQuerySchema)) query: MindMapChangesQuery,
  ): Promise<MindMapChangesResponse> {
    return this.queries.execute<GetMindMapChangesQuery, MindMapChangesResponse>(
      new GetMindMapChangesQuery(auth.userId, boardId, BigInt(query.afterRevision), query.limit),
    );
  }

  @Get('view')
  @ApiOkResponse({ description: "The caller's own view state (`MindMapViewState`)." })
  viewState(
    @CurrentAuth() auth: RequestAuth,
    @Param('boardId') boardId: string,
  ): Promise<MindMapViewState> {
    return this.queries.execute<GetMindMapViewStateQuery, MindMapViewState>(
      new GetMindMapViewStateQuery(auth.userId, boardId),
    );
  }

  @Put('view')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async saveViewState(
    @CurrentAuth() auth: RequestAuth,
    @Param('boardId') boardId: string,
    @Body(new ZodValidationPipe(SaveMindMapViewStateRequestSchema))
    body: SaveMindMapViewStateRequest,
  ): Promise<void> {
    await this.commands.execute(
      new SaveMindMapViewStateCommand(auth.userId, boardId, body.collapsed),
    );
  }
}
