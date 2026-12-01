import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';

import { CLOCK, type Clock, USER_DIRECTORY, type UserDirectory } from '../../../shared/application';
import { UserId } from '../../../shared/domain';
import {
  WorkspaceNotFoundException,
  WorkspacePermissionDeniedException,
  WorkspaceRoles,
} from '../domain';
import {
  WORKSPACE_READ_MODEL,
  type WorkspaceInvitationView,
  type WorkspaceMemberView,
  type WorkspaceReadModel,
  type WorkspaceView,
} from './ports';
import { WorkspaceLoader } from './workspace-loader';

export class GetUserWorkspacesQuery {
  constructor(readonly userId: string) {}
}

@QueryHandler(GetUserWorkspacesQuery)
export class GetUserWorkspacesHandler implements IQueryHandler<
  GetUserWorkspacesQuery,
  WorkspaceView[]
> {
  constructor(@Inject(WORKSPACE_READ_MODEL) private readonly readModel: WorkspaceReadModel) {}

  execute(query: GetUserWorkspacesQuery): Promise<WorkspaceView[]> {
    return this.readModel.listForUser(query.userId);
  }
}

export class GetWorkspaceQuery {
  constructor(
    readonly userId: string,
    readonly workspaceId: string,
  ) {}
}

@QueryHandler(GetWorkspaceQuery)
export class GetWorkspaceHandler implements IQueryHandler<GetWorkspaceQuery, WorkspaceView> {
  constructor(@Inject(WORKSPACE_READ_MODEL) private readonly readModel: WorkspaceReadModel) {}

  async execute(query: GetWorkspaceQuery): Promise<WorkspaceView> {
    const view = await this.readModel.getForUser(query.workspaceId, query.userId);
    if (!view) throw new WorkspaceNotFoundException();
    return view;
  }
}

export class GetWorkspaceMembersQuery {
  constructor(
    readonly userId: string,
    readonly workspaceId: string,
  ) {}
}

@QueryHandler(GetWorkspaceMembersQuery)
export class GetWorkspaceMembersHandler implements IQueryHandler<
  GetWorkspaceMembersQuery,
  WorkspaceMemberView[]
> {
  constructor(
    private readonly loader: WorkspaceLoader,
    @Inject(WORKSPACE_READ_MODEL) private readonly readModel: WorkspaceReadModel,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  async execute(query: GetWorkspaceMembersQuery): Promise<WorkspaceMemberView[]> {
    const workspace = await this.loader.load(query.workspaceId);
    const role = workspace.requireMember(query.userId as UserId);
    // Guests only see that the workspace exists, not who is in it.
    if (role === 'GUEST') throw new WorkspacePermissionDeniedException('view members');

    const members = await this.readModel.members(workspace.id);
    const users = new Map(
      (await this.users.findByIds(members.map((m) => m.userId))).map((u) => [u.id, u]),
    );
    const rank = { OWNER: 0, ADMIN: 1, MEMBER: 2, GUEST: 3 } as const;
    return members
      .map((member) => ({
        userId: member.userId,
        email: users.get(member.userId)?.email ?? '',
        displayName: users.get(member.userId)?.displayName ?? 'Unknown user',
        role: member.role,
        joinedAt: member.joinedAt.toISOString(),
      }))
      .sort((a, b) => rank[a.role] - rank[b.role] || a.displayName.localeCompare(b.displayName));
  }
}

export class GetWorkspaceInvitationsQuery {
  constructor(
    readonly userId: string,
    readonly workspaceId: string,
  ) {}
}

@QueryHandler(GetWorkspaceInvitationsQuery)
export class GetWorkspaceInvitationsHandler implements IQueryHandler<
  GetWorkspaceInvitationsQuery,
  WorkspaceInvitationView[]
> {
  constructor(
    private readonly loader: WorkspaceLoader,
    @Inject(WORKSPACE_READ_MODEL) private readonly readModel: WorkspaceReadModel,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(query: GetWorkspaceInvitationsQuery): Promise<WorkspaceInvitationView[]> {
    const workspace = await this.loader.load(query.workspaceId);
    if (!WorkspaceRoles.isManager(workspace.requireMember(query.userId as UserId))) {
      throw new WorkspacePermissionDeniedException('view invitations');
    }
    return this.readModel.pendingInvitations(workspace.id, this.clock.now());
  }
}
