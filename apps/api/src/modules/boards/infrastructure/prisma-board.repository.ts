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
    const found = await this.tx.executor.board.findUnique({
      where: { id },
      include: { permissions: true },
    });
    if (!found) return null;
    const { permissions, ...row } = found;
    return Board.restore(
      {
        ...row,
        id: row.id as BoardId,
        ownerId: row.ownerId as UserId,
        name: BoardName.create(row.name),
        description: BoardDescription.create(row.description),
      },
      permissions,
    );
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
      if (count === 0) {
        if (await db.board.findUnique({ where: { id }, select: { id: true } })) {
          throw new BoardVersionConflictException(board.loadedVersion);
        }
        // The canvas state (revision) is created by the Canvas module on the first commit.
        await db.board.create({ data: { id, ...data } });
      }
      if (board.permissionsChanged) await this.savePermissions(board);
    });
  }

  /** Explicit permissions are stored as a set: rows not in the aggregate are removed. */
  private async savePermissions(board: Board): Promise<void> {
    const db = this.tx.executor;
    const entries = board.permissionEntries();
    await db.boardPermission.deleteMany({
      where: { boardId: board.id, userId: { notIn: entries.map((e) => e.userId) } },
    });
    for (const entry of entries) {
      const row = { ...entry, boardId: board.id };
      await db.boardPermission.upsert({
        where: { boardId_userId: { boardId: board.id, userId: entry.userId } },
        create: row,
        update: { role: entry.role, grantedBy: entry.grantedBy, updatedAt: entry.updatedAt },
      });
    }
    board.permissionsChanged = false;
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
