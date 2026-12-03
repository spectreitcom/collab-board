import { Module } from '@nestjs/common';

import { BOARD_CONTENT_COPIERS, BOARD_DIRECTORY } from '../../shared/application';
import { IdentityModule } from '../identity/identity.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import {
  AcceptBoardInvitationHandler,
  BOARD_READ_MODEL,
  BoardJoiner,
  CreateBoardInvitationHandler,
  CreateShareLinkHandler,
  GetBoardInvitationsHandler,
  GetBoardShareLinksHandler,
  GetShareLinkPreviewHandler,
  InMemoryBoardContentCopierRegistry,
  JoinBoardViaShareLinkHandler,
  RevokeBoardInvitationHandler,
  RevokeShareLinkHandler,
  BoardAccess,
  BoardAccessDirectory,
  BoardAccessListBuilder,
  BoardUnitOfWork,
  BoardViews,
  ChangeBoardLifecycleHandler,
  CreateBoardHandler,
  DeleteBoardsOfDeletedWorkspace,
  DuplicateBoardHandler,
  GetBoardHandler,
  GetBoardPermissionsHandler,
  GrantBoardPermissionHandler,
  ListBoardsHandler,
  RevokeBoardPermissionHandler,
  SetBoardFavoriteHandler,
  UpdateBoardHandler,
} from './application';
import {
  BOARD_FAVORITES,
  BOARD_INVITATION_REPOSITORY,
  BOARD_REPOSITORY,
  SHARE_LINK_REPOSITORY,
} from './domain';
import { PrismaBoardReadModel } from './infrastructure/prisma-board.read-model';
import {
  PrismaBoardFavorites,
  PrismaBoardRepository,
} from './infrastructure/prisma-board.repository';
import {
  PrismaBoardInvitationRepository,
  PrismaShareLinkRepository,
} from './infrastructure/prisma-sharing.repository';
import { BoardsController } from './presentation/boards.controller';
import { BoardSharingController } from './presentation/sharing.controller';

/**
 * Boards bounded context (spec section 9) with board sharing (spec 12: permissions, invitations, share links).
 * Depends on Workspaces only through WorkspaceDirectory and WorkspaceEnrollment, and publishes
 * BoardDirectory (board permissions) to other modules.
 */
@Module({
  imports: [WorkspacesModule, IdentityModule],
  controllers: [BoardsController, BoardSharingController],
  providers: [
    { provide: BOARD_REPOSITORY, useClass: PrismaBoardRepository },
    { provide: BOARD_FAVORITES, useClass: PrismaBoardFavorites },
    { provide: BOARD_READ_MODEL, useClass: PrismaBoardReadModel },
    { provide: BOARD_INVITATION_REPOSITORY, useClass: PrismaBoardInvitationRepository },
    { provide: SHARE_LINK_REPOSITORY, useClass: PrismaShareLinkRepository },
    BoardAccess,
    BoardViews,
    BoardAccessListBuilder,
    BoardUnitOfWork,
    CreateBoardHandler,
    UpdateBoardHandler,
    ChangeBoardLifecycleHandler,
    DuplicateBoardHandler,
    SetBoardFavoriteHandler,
    GetBoardHandler,
    GetBoardPermissionsHandler,
    GrantBoardPermissionHandler,
    RevokeBoardPermissionHandler,
    ListBoardsHandler,
    BoardJoiner,
    CreateBoardInvitationHandler,
    RevokeBoardInvitationHandler,
    GetBoardInvitationsHandler,
    AcceptBoardInvitationHandler,
    CreateShareLinkHandler,
    RevokeShareLinkHandler,
    GetBoardShareLinksHandler,
    GetShareLinkPreviewHandler,
    JoinBoardViaShareLinkHandler,
    DeleteBoardsOfDeletedWorkspace,
    { provide: BOARD_DIRECTORY, useClass: BoardAccessDirectory },
    { provide: BOARD_CONTENT_COPIERS, useClass: InMemoryBoardContentCopierRegistry },
  ],
  exports: [BOARD_DIRECTORY, BOARD_CONTENT_COPIERS],
})
export class BoardsModule {}
