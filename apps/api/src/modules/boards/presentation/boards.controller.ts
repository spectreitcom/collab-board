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
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Board, BoardListResponse } from '@board/contracts';

import { CurrentAuth, type RequestAuth } from '../../../shared/presentation/http/request-auth';
import {
  type BoardView,
  ChangeBoardLifecycleCommand,
  CreateBoardCommand,
  DuplicateBoardCommand,
  GetBoardQuery,
  ListBoardsQuery,
  SetBoardFavoriteCommand,
  UpdateBoardCommand,
} from '../application';
import {
  BoardListQueryDto,
  BoardListResponseDto,
  BoardResponse,
  BoardSearchQueryDto,
  CreateBoardDto,
  DuplicateBoardDto,
  UpdateBoardDto,
} from './dto/boards.dto';

@ApiTags('boards')
@ApiCookieAuth()
@Controller()
export class BoardsController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}

  @Get('workspaces/:workspaceId/boards')
  @ApiOkResponse({ type: BoardListResponseDto })
  async workspaceBoards(
    @CurrentAuth() auth: RequestAuth,
    @Param('workspaceId') workspaceId: string,
    @Query() query: BoardListQueryDto,
  ): Promise<BoardListResponse> {
    return { items: await this.list(auth, { ...query, workspaceId }) };
  }

  @Post('workspaces/:workspaceId/boards')
  @ApiCreatedResponse({ type: BoardResponse })
  create(
    @CurrentAuth() auth: RequestAuth,
    @Param('workspaceId') workspaceId: string,
    @Body() body: CreateBoardDto,
  ): Promise<Board> {
    return this.commands.execute<CreateBoardCommand, BoardView>(
      new CreateBoardCommand(
        auth.userId,
        workspaceId,
        body.name,
        body.description,
        body.visibility ?? 'WORKSPACE',
      ),
    );
  }

  @Get('boards')
  @ApiOkResponse({
    type: BoardListResponseDto,
    description: 'Search across workspaces; `scope=favorites|recent`.',
  })
  async search(
    @CurrentAuth() auth: RequestAuth,
    @Query() query: BoardSearchQueryDto,
  ): Promise<BoardListResponse> {
    return { items: await this.list(auth, query) };
  }

  @Get('boards/:boardId')
  @ApiOkResponse({ type: BoardResponse })
  get(@CurrentAuth() auth: RequestAuth, @Param('boardId') boardId: string): Promise<Board> {
    return this.queries.execute<GetBoardQuery, BoardView>(new GetBoardQuery(auth.userId, boardId));
  }

  @Patch('boards/:boardId')
  @ApiOkResponse({ type: BoardResponse })
  update(
    @CurrentAuth() auth: RequestAuth,
    @Param('boardId') boardId: string,
    @Body() body: UpdateBoardDto,
  ): Promise<Board> {
    const { expectedVersion, ...changes } = body;
    return this.commands.execute<UpdateBoardCommand, BoardView>(
      new UpdateBoardCommand(auth.userId, boardId, changes, expectedVersion),
    );
  }

  @Delete('boards/:boardId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async remove(@CurrentAuth() auth: RequestAuth, @Param('boardId') boardId: string): Promise<void> {
    await this.commands.execute(new ChangeBoardLifecycleCommand(auth.userId, boardId, 'delete'));
  }

  @Post('boards/:boardId/archive')
  @ApiOkResponse({ type: BoardResponse })
  archive(@CurrentAuth() auth: RequestAuth, @Param('boardId') boardId: string): Promise<Board> {
    return this.lifecycle(auth, boardId, 'archive');
  }

  @Post('boards/:boardId/restore')
  @ApiOkResponse({ type: BoardResponse })
  restore(@CurrentAuth() auth: RequestAuth, @Param('boardId') boardId: string): Promise<Board> {
    return this.lifecycle(auth, boardId, 'restore');
  }

  @Post('boards/:boardId/duplicate')
  @ApiCreatedResponse({ type: BoardResponse })
  duplicate(
    @CurrentAuth() auth: RequestAuth,
    @Param('boardId') boardId: string,
    @Body() body: DuplicateBoardDto,
  ): Promise<Board> {
    return this.commands.execute<DuplicateBoardCommand, BoardView>(
      new DuplicateBoardCommand(auth.userId, boardId, body.name),
    );
  }

  @Post('boards/:boardId/favorite')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async favorite(
    @CurrentAuth() auth: RequestAuth,
    @Param('boardId') boardId: string,
  ): Promise<void> {
    await this.commands.execute(new SetBoardFavoriteCommand(auth.userId, boardId, true));
  }

  @Delete('boards/:boardId/favorite')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async unfavorite(
    @CurrentAuth() auth: RequestAuth,
    @Param('boardId') boardId: string,
  ): Promise<void> {
    await this.commands.execute(new SetBoardFavoriteCommand(auth.userId, boardId, false));
  }

  private list(auth: RequestAuth, options: ListBoardsQuery['options']): Promise<BoardView[]> {
    return this.queries.execute<ListBoardsQuery, BoardView[]>(
      new ListBoardsQuery(auth.userId, options),
    );
  }

  private async lifecycle(
    auth: RequestAuth,
    boardId: string,
    action: 'archive' | 'restore',
  ): Promise<Board> {
    await this.commands.execute(new ChangeBoardLifecycleCommand(auth.userId, boardId, action));
    return this.queries.execute<GetBoardQuery, BoardView>(new GetBoardQuery(auth.userId, boardId));
  }
}
