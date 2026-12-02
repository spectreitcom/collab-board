import type { CanvasElement, CommittedBoardOperation, ElementOperation } from '@board/contracts';
import { Injectable } from '@nestjs/common';

import { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service';
import type { CanvasReadModel } from '../application';
import { toElementView } from '../application/views';
import { elementFromRow } from './prisma-canvas.repositories';

@Injectable()
export class PrismaCanvasReadModel implements CanvasReadModel {
  constructor(private readonly prisma: PrismaService) {}

  /** REPEATABLE READ: the revision and the elements come from the same database snapshot, without blocking writers. */
  snapshot(boardId: string): Promise<{ revision: bigint; elements: CanvasElement[] }> {
    return this.prisma.$transaction(
      async (db) => {
        const state = await db.boardCanvasState.findUnique({ where: { boardId } });
        const rows = await db.canvasElement.findMany({
          where: { boardId, deletedAt: null },
          orderBy: [{ orderKey: 'asc' }, { id: 'asc' }],
        });
        return {
          revision: state?.revision ?? 0n,
          elements: rows.map((row) => toElementView(elementFromRow(row))),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async revision(boardId: string): Promise<bigint> {
    const state = await this.prisma.boardCanvasState.findUnique({ where: { boardId } });
    return state?.revision ?? 0n;
  }

  changes(
    boardId: string,
    afterRevision: bigint,
    limit: number,
  ): Promise<{ revision: bigint; operations: CommittedBoardOperation[] }> {
    return this.prisma.$transaction(
      async (db) => {
        const state = await db.boardCanvasState.findUnique({ where: { boardId } });
        const rows = await db.boardOperation.findMany({
          where: { boardId, revision: { gt: afterRevision } },
          orderBy: { revision: 'asc' },
          take: limit,
        });
        return {
          revision: state?.revision ?? 0n,
          operations: rows.map((row) => ({
            operationId: row.operationId,
            revision: row.revision.toString(),
            actorId: row.actorId,
            clientId: row.clientId,
            operations: row.payload as ElementOperation[],
            elements: (row.result as { elements: CanvasElement[] }).elements,
            createdAt: row.createdAt.toISOString(),
          })),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
}
