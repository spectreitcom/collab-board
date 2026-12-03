import { Injectable } from '@nestjs/common';

import type { BoardContentCopier, BoardContentCopierRegistry } from '../../../shared/application';
import type { BoardKind } from '../domain';

/**
 * Content copiers by board kind (`BOARD_CONTENT_COPIERS`). Content modules register theirs on module init; a kind
 * without a copier is duplicated as the board row only.
 */
@Injectable()
export class InMemoryBoardContentCopierRegistry implements BoardContentCopierRegistry {
  private readonly copiers = new Map<BoardKind, BoardContentCopier>();

  register(copier: BoardContentCopier): void {
    if (this.copiers.has(copier.kind))
      throw new Error(`A content copier for ${copier.kind} boards is already registered`);
    this.copiers.set(copier.kind, copier);
  }

  copierFor(kind: BoardKind): BoardContentCopier | null {
    return this.copiers.get(kind) ?? null;
  }
}
