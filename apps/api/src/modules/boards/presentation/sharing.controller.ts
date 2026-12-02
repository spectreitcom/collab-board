import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import type {
  BoardInvitationList,
  CreatedBoardInvitation,
  CreatedShareLink,
  JoinedBoard,
  ShareLinkList,
  ShareLinkPreview,
} from '@board/contracts';

import { CurrentAuth, type RequestAuth } from '../../../shared/presentation/http/request-auth';
import {
  AcceptBoardInvitationCommand,
  CreateBoardInvitationCommand,
  CreateShareLinkCommand,
  GetBoardInvitationsQuery,
  GetBoardShareLinksQuery,
  GetShareLinkPreviewQuery,
  JoinBoardViaShareLinkCommand,
  RevokeBoardInvitationCommand,
  RevokeShareLinkCommand,
} from '../application';
import {
  BoardInvitationListDto,
  CreateBoardInvitationDto,
  CreatedBoardInvitationDto,
  CreatedShareLinkDto,
  CreateShareLinkDto,
  JoinedBoardDto,
  ShareLinkListDto,
  ShareLinkPreviewDto,
} from './dto/boards.dto';

/** Board invitations and share links (spec 12, ADR-018). Every route requires an authenticated user. */
@ApiTags('sharing')
@ApiCookieAuth()
@Controller()
export class BoardSharingController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}

  @Get('boards/:boardId/invitations')
  @ApiOkResponse({
    type: BoardInvitationListDto,
    description: 'Pending invitations; managers only.',
  })
  invitations(
    @CurrentAuth() auth: RequestAuth,
    @Param('boardId') boardId: string,
  ): Promise<BoardInvitationList> {
    return this.queries.execute<GetBoardInvitationsQuery, BoardInvitationList>(
      new GetBoardInvitationsQuery(auth.userId, boardId),
    );
  }

  @Post('boards/:boardId/invitations')
  @ApiCreatedResponse({ type: CreatedBoardInvitationDto })
  invite(
    @CurrentAuth() auth: RequestAuth,
    @Param('boardId') boardId: string,
    @Body() body: CreateBoardInvitationDto,
  ): Promise<CreatedBoardInvitation> {
    return this.commands.execute<CreateBoardInvitationCommand, CreatedBoardInvitation>(
      new CreateBoardInvitationCommand(auth.userId, boardId, body.email, body.role),
    );
  }

  @Delete('boards/:boardId/invitations/:invitationId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async revokeInvitation(
    @CurrentAuth() auth: RequestAuth,
    @Param('boardId') boardId: string,
    @Param('invitationId') invitationId: string,
  ): Promise<void> {
    await this.commands.execute(
      new RevokeBoardInvitationCommand(auth.userId, boardId, invitationId),
    );
  }

  @Post('board-invitations/:token/accept')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: JoinedBoardDto, description: 'Accept with the token from the link.' })
  acceptByToken(
    @CurrentAuth() auth: RequestAuth,
    @Param('token') token: string,
  ): Promise<JoinedBoard> {
    return this.commands.execute<AcceptBoardInvitationCommand, JoinedBoard>(
      new AcceptBoardInvitationCommand(auth.userId, { token }),
    );
  }

  @Post('board-invitations/by-id/:invitationId/accept')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    type: JoinedBoardDto,
    description: 'Accept from an in-app notification; the e-mail address must still match.',
  })
  acceptById(
    @CurrentAuth() auth: RequestAuth,
    @Param('invitationId') invitationId: string,
  ): Promise<JoinedBoard> {
    return this.commands.execute<AcceptBoardInvitationCommand, JoinedBoard>(
      new AcceptBoardInvitationCommand(auth.userId, { invitationId }),
    );
  }

  @Get('boards/:boardId/share-links')
  @ApiOkResponse({ type: ShareLinkListDto, description: 'Active links; managers only.' })
  shareLinks(
    @CurrentAuth() auth: RequestAuth,
    @Param('boardId') boardId: string,
  ): Promise<ShareLinkList> {
    return this.queries.execute<GetBoardShareLinksQuery, ShareLinkList>(
      new GetBoardShareLinksQuery(auth.userId, boardId),
    );
  }

  @Post('boards/:boardId/share-links')
  @ApiCreatedResponse({ type: CreatedShareLinkDto })
  createShareLink(
    @CurrentAuth() auth: RequestAuth,
    @Param('boardId') boardId: string,
    @Body() body: CreateShareLinkDto,
  ): Promise<CreatedShareLink> {
    return this.commands.execute<CreateShareLinkCommand, CreatedShareLink>(
      new CreateShareLinkCommand(auth.userId, boardId, body.role, body.expiresInDays ?? null),
    );
  }

  @Delete('boards/:boardId/share-links/:linkId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async revokeShareLink(
    @CurrentAuth() auth: RequestAuth,
    @Param('boardId') boardId: string,
    @Param('linkId') linkId: string,
  ): Promise<void> {
    await this.commands.execute(new RevokeShareLinkCommand(auth.userId, boardId, linkId));
  }

  @Get('share-links/:token')
  @ApiOkResponse({ type: ShareLinkPreviewDto })
  previewShareLink(
    @CurrentAuth() auth: RequestAuth,
    @Param('token') token: string,
  ): Promise<ShareLinkPreview> {
    return this.queries.execute<GetShareLinkPreviewQuery, ShareLinkPreview>(
      new GetShareLinkPreviewQuery(auth.userId, token),
    );
  }

  @Post('share-links/:token/join')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: JoinedBoardDto })
  joinViaShareLink(
    @CurrentAuth() auth: RequestAuth,
    @Param('token') token: string,
  ): Promise<JoinedBoard> {
    return this.commands.execute<JoinBoardViaShareLinkCommand, JoinedBoard>(
      new JoinBoardViaShareLinkCommand(auth.userId, token),
    );
  }
}
