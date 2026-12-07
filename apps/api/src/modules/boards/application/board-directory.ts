import { Inject, Injectable } from '@nestjs/common';

import {
  WORKSPACE_DIRECTORY,
  type BoardAccessSummary,
  type BoardDirectory,
  type WorkspaceDirectory,
} from '../../../shared/application';
import {
  BoardAccessPolicy,
  BoardId,
  BoardNotFoundException,
  BOARD_REPOSITORY,
  type BoardRepository,
} from '../domain';
import { BoardAccess } from './board-access';

/** Publishes the effective board permissions (BoardAccessPolicy) to other modules. */
@Injectable()
export class BoardAccessDirectory implements BoardDirectory {
  constructor(
    private readonly boards: BoardAccess,
    @Inject(BOARD_REPOSITORY) private readonly repository: BoardRepository,
    @Inject(WORKSPACE_DIRECTORY) private readonly workspaces: WorkspaceDirectory,
  ) {}

  async describe(
    rawBoardId: string,
  ): Promise<{ id: string; name: string; workspaceId: string } | null> {
    const id = BoardId.parse(rawBoardId);
    const board = id ? await this.repository.findById(id) : null;
    if (!board || board.status === 'DELETED') return null;
    return { id: board.id, name: board.name.value, workspaceId: board.workspaceId };
  }

  async access(boardId: string, userId: string): Promise<BoardAccessSummary | null> {
    try {
      const { board, permissions } = await this.boards.require(boardId, userId);
      return {
        boardId: board.id,
        workspaceId: board.workspaceId,
        kind: board.kind,
        canView: permissions.canView,
        canEdit: permissions.canEdit,
        canComment: permissions.canComment,
        canManage: permissions.canManage,
        archived: board.status === 'ARCHIVED',
      };
    } catch (error) {
      if (error instanceof BoardNotFoundException) return null;
      throw error;
    }
  }

  /**
   * Same rules as `access` (BoardAccessPolicy + workspace membership), evaluated for every workspace member.
   * Owner and explicit-permission holders are included only while they are workspace members, as in `access`.
   */
  async viewers(rawBoardId: string): Promise<string[]> {
    const id = BoardId.parse(rawBoardId);
    const board = id ? await this.repository.findById(id) : null;
    if (!board || board.status === 'DELETED') return [];
    const members = await this.workspaces.listMembers(board.workspaceId);
    return members
      .filter(
        (member) =>
          BoardAccessPolicy.evaluate(board, {
            userId: member.userId,
            workspaceRole: member.role,
            explicitRole: board.explicitRole(member.userId),
          }).canView,
      )
      .map((member) => member.userId);
  }
}
