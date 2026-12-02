import { Module } from '@nestjs/common';

import { BOARD_DIRECTORY } from '../../shared/application';
import { IdentityModule } from '../identity/identity.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import {
  BOARD_READ_MODEL,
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
import { BOARD_FAVORITES, BOARD_REPOSITORY } from './domain';
import { PrismaBoardReadModel } from './infrastructure/prisma-board.read-model';
import {
  PrismaBoardFavorites,
  PrismaBoardRepository,
} from './infrastructure/prisma-board.repository';
import { BoardsController } from './presentation/boards.controller';

/**
 * Boards bounded context (spec section 9). Depends on Workspaces only through WorkspaceDirectory and publishes
 * BoardDirectory (board permissions) to other modules.
 */
@Module({
  imports: [WorkspacesModule, IdentityModule],
  controllers: [BoardsController],
  providers: [
    { provide: BOARD_REPOSITORY, useClass: PrismaBoardRepository },
    { provide: BOARD_FAVORITES, useClass: PrismaBoardFavorites },
    { provide: BOARD_READ_MODEL, useClass: PrismaBoardReadModel },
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
    GetBoardPermissionsHandler,
    GrantBoardPermissionHandler,
    ListBoardsHandler,
    RevokeBoardPermissionHandler,
    DeleteBoardsOfDeletedWorkspace,
    { provide: BOARD_DIRECTORY, useClass: BoardAccessDirectory },
  ],
  exports: [BOARD_DIRECTORY],
})
export class BoardsModule {}
