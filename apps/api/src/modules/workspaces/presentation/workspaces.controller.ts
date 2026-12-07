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
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import type {
  AcceptedWorkspaceInvitation,
  CreatedWorkspaceInvitation,
  Workspace,
  WorkspaceInvitationListResponse,
  WorkspaceListResponse,
  WorkspaceMemberListResponse,
} from '@board/contracts';

import { CurrentAuth, type RequestAuth } from '../../../shared/presentation/http/request-auth';
import {
  AcceptWorkspaceInvitationCommand,
  ChangeWorkspaceMemberRoleCommand,
  type CreatedInvitation,
  CreateWorkspaceCommand,
  DeleteWorkspaceCommand,
  GetUserWorkspacesQuery,
  GetWorkspaceInvitationsQuery,
  GetWorkspaceMembersQuery,
  GetWorkspaceQuery,
  InviteWorkspaceMemberCommand,
  RemoveWorkspaceMemberCommand,
  RenameWorkspaceCommand,
  RevokeWorkspaceInvitationCommand,
  TransferWorkspaceOwnershipCommand,
  type WorkspaceInvitationView,
  type WorkspaceMemberView,
  type WorkspaceView,
} from '../application';
import {
  AcceptedInvitationResponseDto,
  ChangeMemberRoleDto,
  CreatedInvitationResponseDto,
  CreateWorkspaceDto,
  InviteMemberDto,
  RenameWorkspaceDto,
  TransferOwnershipDto,
  WorkspaceInvitationListResponseDto,
  WorkspaceListResponseDto,
  WorkspaceMemberListResponseDto,
  WorkspaceResponse,
} from './dto/workspaces.dto';

@ApiTags('workspaces')
@ApiCookieAuth()
@Controller('workspaces')
export class WorkspacesController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}

  @Get()
  @ApiOkResponse({ type: WorkspaceListResponseDto })
  async list(@CurrentAuth() auth: RequestAuth): Promise<WorkspaceListResponse> {
    return {
      items: await this.queries.execute<GetUserWorkspacesQuery, WorkspaceView[]>(
        new GetUserWorkspacesQuery(auth.userId),
      ),
    };
  }

  @Post()
  @ApiCreatedResponse({ type: WorkspaceResponse })
  create(@CurrentAuth() auth: RequestAuth, @Body() body: CreateWorkspaceDto): Promise<Workspace> {
    return this.commands.execute<CreateWorkspaceCommand, WorkspaceView>(
      new CreateWorkspaceCommand(auth.userId, body.name),
    );
  }

  @Get(':workspaceId')
  @ApiOkResponse({ type: WorkspaceResponse })
  get(
    @CurrentAuth() auth: RequestAuth,
    @Param('workspaceId') workspaceId: string,
  ): Promise<Workspace> {
    return this.queries.execute<GetWorkspaceQuery, WorkspaceView>(
      new GetWorkspaceQuery(auth.userId, workspaceId),
    );
  }

  @Patch(':workspaceId')
  @ApiOkResponse({ type: WorkspaceResponse })
  async rename(
    @CurrentAuth() auth: RequestAuth,
    @Param('workspaceId') workspaceId: string,
    @Body() body: RenameWorkspaceDto,
  ): Promise<Workspace> {
    await this.commands.execute(new RenameWorkspaceCommand(auth.userId, workspaceId, body.name));
    return this.queries.execute<GetWorkspaceQuery, WorkspaceView>(
      new GetWorkspaceQuery(auth.userId, workspaceId),
    );
  }

  @Delete(':workspaceId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({
    description: 'Owner only. Boards of the workspace are deleted asynchronously.',
  })
  async remove(
    @CurrentAuth() auth: RequestAuth,
    @Param('workspaceId') workspaceId: string,
  ): Promise<void> {
    await this.commands.execute(new DeleteWorkspaceCommand(auth.userId, workspaceId));
  }

  @Get(':workspaceId/members')
  @ApiOkResponse({ type: WorkspaceMemberListResponseDto })
  async members(
    @CurrentAuth() auth: RequestAuth,
    @Param('workspaceId') workspaceId: string,
  ): Promise<WorkspaceMemberListResponse> {
    return {
      items: await this.queries.execute<GetWorkspaceMembersQuery, WorkspaceMemberView[]>(
        new GetWorkspaceMembersQuery(auth.userId, workspaceId),
      ),
    };
  }

  @Patch(':workspaceId/members/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async changeRole(
    @CurrentAuth() auth: RequestAuth,
    @Param('workspaceId') workspaceId: string,
    @Param('userId') userId: string,
    @Body() body: ChangeMemberRoleDto,
  ): Promise<void> {
    await this.commands.execute(
      new ChangeWorkspaceMemberRoleCommand(auth.userId, workspaceId, userId, body.role),
    );
  }

  @Delete(':workspaceId/members/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({
    description: 'Removes a member; removing yourself leaves the workspace.',
  })
  async removeMember(
    @CurrentAuth() auth: RequestAuth,
    @Param('workspaceId') workspaceId: string,
    @Param('userId') userId: string,
  ): Promise<void> {
    await this.commands.execute(new RemoveWorkspaceMemberCommand(auth.userId, workspaceId, userId));
  }

  @Post(':workspaceId/ownership')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async transferOwnership(
    @CurrentAuth() auth: RequestAuth,
    @Param('workspaceId') workspaceId: string,
    @Body() body: TransferOwnershipDto,
  ): Promise<void> {
    await this.commands.execute(
      new TransferWorkspaceOwnershipCommand(auth.userId, workspaceId, body.userId),
    );
  }

  @Get(':workspaceId/invitations')
  @ApiOkResponse({ type: WorkspaceInvitationListResponseDto })
  async invitations(
    @CurrentAuth() auth: RequestAuth,
    @Param('workspaceId') workspaceId: string,
  ): Promise<WorkspaceInvitationListResponse> {
    return {
      items: await this.queries.execute<GetWorkspaceInvitationsQuery, WorkspaceInvitationView[]>(
        new GetWorkspaceInvitationsQuery(auth.userId, workspaceId),
      ),
    };
  }

  @Post(':workspaceId/invitations')
  @ApiCreatedResponse({ type: CreatedInvitationResponseDto })
  invite(
    @CurrentAuth() auth: RequestAuth,
    @Param('workspaceId') workspaceId: string,
    @Body() body: InviteMemberDto,
  ): Promise<CreatedWorkspaceInvitation> {
    return this.commands.execute<InviteWorkspaceMemberCommand, CreatedInvitation>(
      new InviteWorkspaceMemberCommand(auth.userId, workspaceId, body.email, body.role),
    );
  }

  @Delete(':workspaceId/invitations/:invitationId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async revokeInvitation(
    @CurrentAuth() auth: RequestAuth,
    @Param('workspaceId') workspaceId: string,
    @Param('invitationId') invitationId: string,
  ): Promise<void> {
    await this.commands.execute(
      new RevokeWorkspaceInvitationCommand(auth.userId, workspaceId, invitationId),
    );
  }
}

@ApiTags('workspaces')
@ApiCookieAuth()
@Controller('invitations')
export class InvitationsController {
  constructor(private readonly commands: CommandBus) {}

  @Post(':token/accept')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: AcceptedInvitationResponseDto })
  accept(
    @CurrentAuth() auth: RequestAuth,
    @Param('token') token: string,
  ): Promise<AcceptedWorkspaceInvitation> {
    return this.commands.execute(new AcceptWorkspaceInvitationCommand(auth.userId, { token }));
  }

  /** Accept from an in-app notification; the e-mail address must still match. */
  @Post('by-id/:invitationId/accept')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: AcceptedInvitationResponseDto })
  acceptById(
    @CurrentAuth() auth: RequestAuth,
    @Param('invitationId') invitationId: string,
  ): Promise<AcceptedWorkspaceInvitation> {
    return this.commands.execute(
      new AcceptWorkspaceInvitationCommand(auth.userId, { invitationId }),
    );
  }
}
