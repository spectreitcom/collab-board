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
import type { Board, BoardAccessList, BoardListResponse } from '@board/contracts';

import { CurrentAuth, type RequestAuth } from '../../../shared/presentation/http/request-auth';
import {
  type BoardView,
  ChangeBoardLifecycleCommand,
  CreateBoardCommand,
  DuplicateBoardCommand,
  GetBoardPermissionsQuery,
  GetBoardQuery,
  GrantBoardPermissionCommand,
  ListBoardsQuery,
  RevokeBoardPermissionCommand,
  SetBoardFavoriteCommand,
  UpdateBoardCommand,
} from '../application';
import {
  BoardAccessListDto,
  BoardListQueryDto,
  BoardListResponseDto,
  BoardResponse,
  BoardSearchQueryDto,
  CreateBoardDto,
  DuplicateBoardDto,
  GrantBoardPermissionDto,
  UpdateBoardDto,
  UpdateBoardPermissionDto,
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
        body.kind ?? 'WHITEBOARD',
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

  @Get('boards/:boardId/permissions')
  @ApiOkResponse({ type: BoardAccessListDto, description: 'The owner and explicit permissions.' })
  permissions(
    @CurrentAuth() auth: RequestAuth,
    @Param('boardId') boardId: string,
  ): Promise<BoardAccessList> {
    return this.queries.execute<GetBoardPermissionsQuery, BoardAccessList>(
      new GetBoardPermissionsQuery(auth.userId, boardId),
    );
  }

  @Post('boards/:boardId/permissions')
  @ApiCreatedResponse({
    type: BoardAccessListDto,
    description: 'Grants (or changes) a role; board managers only.',
  })
  grant(
    @CurrentAuth() auth: RequestAuth,
    @Param('boardId') boardId: string,
    @Body() body: GrantBoardPermissionDto,
  ): Promise<BoardAccessList> {
    return this.commands.execute<GrantBoardPermissionCommand, BoardAccessList>(
      new GrantBoardPermissionCommand(auth.userId, boardId, body.userId, body.role),
    );
  }

  @Patch('boards/:boardId/permissions/:userId')
  @ApiOkResponse({ type: BoardAccessListDto })
  changePermission(
    @CurrentAuth() auth: RequestAuth,
    @Param('boardId') boardId: string,
    @Param('userId') userId: string,
    @Body() body: UpdateBoardPermissionDto,
  ): Promise<BoardAccessList> {
    return this.commands.execute<GrantBoardPermissionCommand, BoardAccessList>(
      new GrantBoardPermissionCommand(auth.userId, boardId, userId, body.role, true),
    );
  }

  @Delete('boards/:boardId/permissions/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async revokePermission(
    @CurrentAuth() auth: RequestAuth,
    @Param('boardId') boardId: string,
    @Param('userId') userId: string,
  ): Promise<void> {
    await this.commands.execute(new RevokeBoardPermissionCommand(auth.userId, boardId, userId));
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
