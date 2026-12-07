import { Inject, Injectable } from '@nestjs/common';

import {
  BOARD_DIRECTORY,
  type BoardAccessSummary,
  type BoardDirectory,
} from '../../../shared/application';
import type { DomainException } from '../../../shared/domain';
import {
  BoardId,
  BoardNotFoundException,
  BoardReadOnlyException,
  CommentPermissionDeniedException,
  CommentsNotSupportedException,
} from '../domain';

export type CommentNeed = 'view' | 'comment';

/** Board-level rules shared by every comment use case (boards are reached only through the BoardDirectory port). */
@Injectable()
export class CommentAccess {
  constructor(@Inject(BOARD_DIRECTORY) private readonly boards: BoardDirectory) {}

  /**
   * Board not visible: 404 (`notFound` lets thread routes answer with their own reason). Not a whiteboard: 422.
   * For `'comment'`: archived boards are read-only (403 BOARD_READ_ONLY), then the caller needs `canComment`.
   */
  async require(
    rawBoardId: string,
    userId: string,
    need: CommentNeed,
    notFound: () => DomainException = () => new BoardNotFoundException(),
  ): Promise<BoardAccessSummary> {
    const boardId = BoardId.parse(rawBoardId);
    const access = boardId ? await this.boards.access(boardId, userId) : null;
    if (!access?.canView) throw notFound();
    if (access.kind !== 'WHITEBOARD') throw new CommentsNotSupportedException();
    if (need === 'comment') {
      if (access.archived) throw new BoardReadOnlyException();
      if (!access.canComment) throw new CommentPermissionDeniedException();
    }
    return access;
  }
}
