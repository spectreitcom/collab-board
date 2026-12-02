import { Injectable } from '@nestjs/common';

import type { BoardAccessSummary, BoardDirectory } from '../../../shared/application';
import { BoardNotFoundException } from '../domain';
import { BoardAccess } from './board-access';

/** Publishes the effective board permissions (BoardAccessPolicy) to other modules. */
@Injectable()
export class BoardAccessDirectory implements BoardDirectory {
  constructor(private readonly boards: BoardAccess) {}

  async access(boardId: string, userId: string): Promise<BoardAccessSummary | null> {
    try {
      const { board, permissions } = await this.boards.require(boardId, userId);
      return {
        boardId: board.id,
        workspaceId: board.workspaceId,
        canView: permissions.canView,
        canEdit: permissions.canEdit,
      };
    } catch (error) {
      if (error instanceof BoardNotFoundException) return null;
      throw error;
    }
  }
}
