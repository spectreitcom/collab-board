import type {
  CommittedMindMapOperation,
  MindMapOperation,
  MindMapSettings,
  MindMapTopic,
} from '@board/contracts';
import { Injectable } from '@nestjs/common';

import { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service';
import type { MindMapReadModel } from '../application/ports';

const ROOT_TITLE = 'Central Topic';

@Injectable()
export class PrismaMindMapReadModel implements MindMapReadModel {
  constructor(private readonly prisma: PrismaService) {}

  /** REPEATABLE READ: the revision, settings and topics come from the same database snapshot. */
  snapshot(
    boardId: string,
  ): Promise<{ revision: bigint; settings: MindMapSettings; topics: MindMapTopic[] }> {
    return this.prisma.$transaction(
      async (db) => {
        const map = await db.mindMap.findUnique({ where: { boardId } });
        if (!map) {
          return {
            revision: 0n,
            settings: { layout: 'MAP' as const, version: 1 },
            topics: [await this.virtualRoot(db, boardId)],
          };
        }
        const rows = await db.mindMapTopic.findMany({
          where: { boardId, deletedAt: null },
          orderBy: [{ orderKey: 'asc' }, { id: 'asc' }],
        });
        return {
          revision: map.revision,
          settings: { layout: map.layout as MindMapSettings['layout'], version: map.version },
          topics: rows.map((row): MindMapTopic => ({
            ...row,
            side: row.side as MindMapTopic['side'],
            createdAt: row.createdAt.toISOString(),
            updatedAt: row.updatedAt.toISOString(),
            deletedAt: row.deletedAt?.toISOString() ?? null,
          })),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  changes(
    boardId: string,
    afterRevision: bigint,
    limit: number,
  ): Promise<{ revision: bigint; operations: CommittedMindMapOperation[] }> {
    return this.prisma.$transaction(
      async (db) => {
        const map = await db.mindMap.findUnique({ where: { boardId } });
        const rows = await db.mindMapOperation.findMany({
          where: { boardId, revision: { gt: afterRevision } },
          orderBy: { revision: 'asc' },
          take: limit,
        });
        return {
          revision: map?.revision ?? 0n,
          operations: rows.map((row) => {
            const result = row.result as {
              topics: MindMapTopic[];
              settings: MindMapSettings | null;
            };
            return {
              operationId: row.operationId,
              revision: row.revision.toString(),
              actorId: row.actorId,
              clientId: row.clientId,
              operations: row.payload as MindMapOperation[],
              topics: result.topics,
              settings: result.settings,
              createdAt: row.createdAt.toISOString(),
            };
          }),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  /** The root topic of a board whose map row does not exist yet; owner and creation time come from the board. */
  private async virtualRoot(db: Prisma.TransactionClient, boardId: string): Promise<MindMapTopic> {
    const rows = await db.$queryRaw<{ owner_id: string; created_at: Date }[]>`
      SELECT owner_id, created_at FROM boards WHERE id = ${boardId}::uuid`;
    const board = rows[0];
    if (!board) throw new Error(`Board ${boardId} not found`);
    const at = board.created_at.toISOString();
    return {
      id: boardId,
      boardId,
      parentId: null,
      orderKey: 'a0',
      side: null,
      title: ROOT_TITLE,
      version: 1,
      createdBy: board.owner_id,
      updatedBy: board.owner_id,
      createdAt: at,
      updatedAt: at,
      deletedAt: null,
    };
  }
}
