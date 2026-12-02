import { Inject, Injectable } from '@nestjs/common';

import {
  BOARD_DIRECTORY,
  type BoardAccessSummary,
  type BoardDirectory,
} from '../../../shared/application';
import {
  CanvasBoardNotFoundException,
  CanvasEditDeniedException,
  CanvasWrongBoardKindException,
} from '../domain';

/** Canvas authorization follows the board (BoardAccessPolicy via BoardDirectory, spec 12). */
@Injectable()
export class CanvasAccess {
  constructor(@Inject(BOARD_DIRECTORY) private readonly boards: BoardDirectory) {}

  async requireViewable(boardId: string, userId: string): Promise<BoardAccessSummary> {
    const access = await this.boards.access(boardId, userId);
    if (!access?.canView) throw new CanvasBoardNotFoundException();
    if (access.kind !== 'WHITEBOARD') throw new CanvasWrongBoardKindException();
    return access;
  }

  /** Archived boards are read-only: `canEdit` is false for them. */
  async requireEditable(boardId: string, userId: string): Promise<BoardAccessSummary> {
    const access = await this.requireViewable(boardId, userId);
    if (!access.canEdit) throw new CanvasEditDeniedException();
    return access;
  }
}
