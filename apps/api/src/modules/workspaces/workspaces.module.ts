import { Module } from '@nestjs/common';

import { WORKSPACE_DIRECTORY, WORKSPACE_ENROLLMENT } from '../../shared/application';
import { IdentityModule } from '../identity/identity.module';
import {
  AcceptWorkspaceInvitationHandler,
  ChangeWorkspaceMemberRoleHandler,
  CreateWorkspaceHandler,
  DeleteWorkspaceHandler,
  GetUserWorkspacesHandler,
  GetWorkspaceHandler,
  GetWorkspaceInvitationsHandler,
  GetWorkspaceMembersHandler,
  InviteWorkspaceMemberHandler,
  RemoveWorkspaceMemberHandler,
  RenameWorkspaceHandler,
  RevokeWorkspaceInvitationHandler,
  TransferWorkspaceOwnershipHandler,
  WORKSPACE_READ_MODEL,
  WorkspaceGuestEnrollment,
  WorkspaceLoader,
  WorkspaceUnitOfWork,
} from './application';
import { INVITATION_REPOSITORY, WORKSPACE_REPOSITORY } from './domain';
import {
  PrismaWorkspaceInvitationRepository,
  PrismaWorkspaceRepository,
} from './infrastructure/prisma-workspace.repository';
import { PrismaWorkspaceReadModel } from './infrastructure/prisma-workspace.read-model';
import { InvitationsController, WorkspacesController } from './presentation/workspaces.controller';

/** Workspaces bounded context (spec section 8). Publishes WorkspaceDirectory and WorkspaceEnrollment. */
@Module({
  imports: [IdentityModule],
  controllers: [WorkspacesController, InvitationsController],
  providers: [
    { provide: WORKSPACE_REPOSITORY, useClass: PrismaWorkspaceRepository },
    { provide: INVITATION_REPOSITORY, useClass: PrismaWorkspaceInvitationRepository },
    PrismaWorkspaceReadModel,
    { provide: WORKSPACE_READ_MODEL, useExisting: PrismaWorkspaceReadModel },
    { provide: WORKSPACE_DIRECTORY, useExisting: PrismaWorkspaceReadModel },
    WorkspaceLoader,
    WorkspaceUnitOfWork,
    { provide: WORKSPACE_ENROLLMENT, useClass: WorkspaceGuestEnrollment },
    CreateWorkspaceHandler,
    RenameWorkspaceHandler,
    DeleteWorkspaceHandler,
    InviteWorkspaceMemberHandler,
    RevokeWorkspaceInvitationHandler,
    AcceptWorkspaceInvitationHandler,
    ChangeWorkspaceMemberRoleHandler,
    RemoveWorkspaceMemberHandler,
    TransferWorkspaceOwnershipHandler,
    GetUserWorkspacesHandler,
    GetWorkspaceHandler,
    GetWorkspaceMembersHandler,
    GetWorkspaceInvitationsHandler,
  ],
  exports: [WORKSPACE_DIRECTORY, WORKSPACE_ENROLLMENT],
})
export class WorkspacesModule {}
