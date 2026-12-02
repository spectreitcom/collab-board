import { Inject, Injectable } from '@nestjs/common';

import {
  BOARD_DIRECTORY,
  type BoardAccessSummary,
  type BoardDirectory,
} from '../../../shared/application';
import {
  MindMapEditDeniedException,
  MindMapNotFoundException,
  MindMapWrongBoardKindException,
} from '../domain';

/** Mind map authorization follows the board (BoardAccessPolicy via BoardDirectory). */
@Injectable()
export class MindMapAccess {
  constructor(@Inject(BOARD_DIRECTORY) private readonly boards: BoardDirectory) {}

  async requireViewable(boardId: string, userId: string): Promise<BoardAccessSummary> {
    const access = await this.boards.access(boardId, userId);
    if (!access?.canView) throw new MindMapNotFoundException();
    if (access.kind !== 'MIND_MAP') throw new MindMapWrongBoardKindException();
    return access;
  }

  /** Archived boards are read-only: `canEdit` is false for them. */
  async requireEditable(boardId: string, userId: string): Promise<BoardAccessSummary> {
    const access = await this.requireViewable(boardId, userId);
    if (!access.canEdit) throw new MindMapEditDeniedException();
    return access;
  }
}
