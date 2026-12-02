import { Inject, Injectable } from '@nestjs/common';

import { WORKSPACE_DIRECTORY, type WorkspaceDirectory } from '../../../shared/application';
import {
  type Board,
  BoardAccessPolicy,
  BoardId,
  BoardNotFoundException,
  type BoardPermissions,
  BoardPermissionDeniedException,
  BOARD_REPOSITORY,
  type BoardRepository,
  type BoardRole,
} from '../domain';

export type BoardCapability = keyof Omit<BoardPermissions, 'canView'>;

export interface AccessibleBoard {
  board: Board;
  role: BoardRole;
  permissions: BoardPermissions;
  workspaceName: string;
}

const ACTIONS: Record<BoardCapability, string> = {
  canEdit: 'edit this board',
  canComment: 'comment on this board',
  canManage: 'manage this board',
  canDelete: 'delete this board',
};

/**
 * Loads a board and evaluates BoardAccessPolicy for the caller. Boards the caller cannot view are reported as
 * missing (no existence leak); missing capabilities are 403.
 */
@Injectable()
export class BoardAccess {
  constructor(
    @Inject(BOARD_REPOSITORY) private readonly boards: BoardRepository,
    @Inject(WORKSPACE_DIRECTORY) private readonly workspaces: WorkspaceDirectory,
  ) {}

  async require(
    rawBoardId: string,
    userId: string,
    capability?: BoardCapability,
  ): Promise<AccessibleBoard> {
    const id = BoardId.parse(rawBoardId);
    const board = id ? await this.boards.findById(id) : null;
    if (!board) throw new BoardNotFoundException();

    const membership = await this.workspaces.membership(board.workspaceId, userId);
    const { role, ...permissions } = BoardAccessPolicy.evaluate(board, {
      userId,
      workspaceRole: membership?.role ?? null,
      explicitRole: board.explicitRole(userId),
    });
    if (!role || !permissions.canView || !membership) throw new BoardNotFoundException();
    if (capability && !permissions[capability])
      throw new BoardPermissionDeniedException(ACTIONS[capability]);
    return { board, role, permissions, workspaceName: membership.workspaceName };
  }
}
