import { Injectable } from '@nestjs/common';

import { isUuid } from '../../../shared/domain';
import type { Prisma } from '../../../generated/prisma/client';
import { PrismaTransactionManager } from '../../../shared/infrastructure/prisma/prisma-transaction-manager';
import type { BoardReadModel, BoardRecord, BoardSearch } from '../application/views';

type Row = Prisma.BoardGetPayload<{ include: { favorites: true; permissions: true } }>;

function toRecord(row: Row): BoardRecord {
  const { favorites, permissions, deletedAt: _deletedAt, ...board } = row;
  return { ...board, isFavorite: favorites.length > 0, explicitRole: permissions[0]?.role ?? null };
}

/** The caller's favorite flag and explicit permission only. */
const forUser = (userId: string) => ({
  favorites: { where: { userId } },
  permissions: { where: { userId } },
});

/**
 * Pre-filters candidates in SQL with the same rules as BoardAccessPolicy (owner, non-private boards for
 * owners/admins/members, boards shared with the caller); the policy still decides per board.
 */
@Injectable()
export class PrismaBoardReadModel implements BoardReadModel {
  constructor(private readonly tx: PrismaTransactionManager) {}

  async findOne(boardId: string, userId: string): Promise<BoardRecord | null> {
    if (!isUuid(boardId)) return null;
    const row = await this.tx.executor.board.findFirst({
      where: { id: boardId, status: { not: 'DELETED' } },
      include: forUser(userId),
    });
    return row ? toRecord(row) : null;
  }

  async search(criteria: BoardSearch): Promise<BoardRecord[]> {
    const shared: Prisma.BoardWhereInput = { permissions: { some: { userId: criteria.userId } } };
    const visibleIn: Prisma.BoardWhereInput[] = criteria.workspaces.map(({ workspaceId, role }) =>
      role === 'GUEST'
        ? { workspaceId, OR: [{ ownerId: criteria.userId }, shared] }
        : {
            workspaceId,
            OR: [{ ownerId: criteria.userId }, { visibility: { not: 'PRIVATE' } }, shared],
          },
    );
    const rows = await this.tx.executor.board.findMany({
      where: {
        AND: [
          { OR: visibleIn },
          { status: criteria.status },
          criteria.query ? { name: { contains: criteria.query, mode: 'insensitive' } } : {},
          criteria.favoritesOnly ? { favorites: { some: { userId: criteria.userId } } } : {},
        ],
      },
      include: forUser(criteria.userId),
      orderBy: { updatedAt: 'desc' },
      take: criteria.limit,
    });
    return rows.map(toRecord);
  }
}
