import { Injectable } from '@nestjs/common';

import type { UserId } from '../../../shared/domain';
import { PrismaTransactionManager } from '../../../shared/infrastructure/prisma/prisma-transaction-manager';
import {
  Board,
  BoardDescription,
  type BoardFavorites,
  type BoardId,
  BoardName,
  type BoardRepository,
  BoardVersionConflictException,
} from '../domain';

@Injectable()
export class PrismaBoardRepository implements BoardRepository {
  constructor(private readonly tx: PrismaTransactionManager) {}

  async findById(id: BoardId): Promise<Board | null> {
    const row = await this.tx.executor.board.findUnique({ where: { id } });
    if (!row) return null;
    return Board.restore({
      ...row,
      id: row.id as BoardId,
      ownerId: row.ownerId as UserId,
      name: BoardName.create(row.name),
      description: BoardDescription.create(row.description),
    });
  }

  async save(board: Board): Promise<void> {
    const { id, name, description, ...rest } = board.toSnapshot();
    const data = { ...rest, name: name.value, description: description.value };
    await this.tx.run(async () => {
      const db = this.tx.executor;
      const { count } = await db.board.updateMany({
        where: { id, version: board.loadedVersion },
        data,
      });
      if (count === 1) return;
      if (await db.board.findUnique({ where: { id }, select: { id: true } })) {
        throw new BoardVersionConflictException(board.loadedVersion);
      }
      // New board: its canvas state starts at revision 0 (spec section 19).
      await db.board.create({
        data: { id, ...data, canvasState: { create: { revision: 0n, updatedAt: data.createdAt } } },
      });
    });
  }

  async deleteAllInWorkspace(workspaceId: string, now: Date): Promise<number> {
    const { count } = await this.tx.executor.board.updateMany({
      where: { workspaceId, status: { not: 'DELETED' } },
      data: { status: 'DELETED', deletedAt: now, updatedAt: now, version: { increment: 1 } },
    });
    return count;
  }
}

@Injectable()
export class PrismaBoardFavorites implements BoardFavorites {
  constructor(private readonly tx: PrismaTransactionManager) {}

  async add(userId: string, boardId: BoardId, now: Date): Promise<void> {
    await this.tx.executor.boardFavorite.upsert({
      where: { userId_boardId: { userId, boardId } },
      create: { userId, boardId, createdAt: now },
      update: {},
    });
  }

  async remove(userId: string, boardId: BoardId): Promise<void> {
    await this.tx.executor.boardFavorite.deleteMany({ where: { userId, boardId } });
  }
}
