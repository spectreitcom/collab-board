import { Inject, Injectable } from '@nestjs/common';

import type { BoardAccessSummary, BoardDirectory } from '../../../shared/application';
import { BoardId, BoardNotFoundException, BOARD_REPOSITORY, type BoardRepository } from '../domain';
import { BoardAccess } from './board-access';

/** Publishes the effective board permissions (BoardAccessPolicy) to other modules. */
@Injectable()
export class BoardAccessDirectory implements BoardDirectory {
  constructor(
    private readonly boards: BoardAccess,
    @Inject(BOARD_REPOSITORY) private readonly repository: BoardRepository,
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
      };
    } catch (error) {
      if (error instanceof BoardNotFoundException) return null;
      throw error;
    }
  }
}
