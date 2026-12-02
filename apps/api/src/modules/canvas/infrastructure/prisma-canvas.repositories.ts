import { Injectable } from '@nestjs/common';

import type { Prisma } from '../../../generated/prisma/client';
import type { UserId } from '../../../shared/domain';
import { PrismaTransactionManager } from '../../../shared/infrastructure/prisma/prisma-transaction-manager';
import {
  type BoardRevisions,
  CanvasElement,
  type CanvasElementRepository,
  type ElementId,
  type ElementPropertiesData,
  type ElementType,
  type JournalEntry,
  type OperationJournal,
} from '../domain';

type ElementRow = NonNullable<
  Awaited<ReturnType<PrismaTransactionManager['executor']['canvasElement']['findUnique']>>
>;

/** Rows are written only through the domain, so stored types and properties are valid. */
export function elementFromRow(row: ElementRow): CanvasElement {
  return CanvasElement.restore({
    ...row,
    id: row.id as ElementId,
    type: row.type as ElementType,
    properties: row.properties as ElementPropertiesData,
    createdBy: row.createdBy as UserId,
    updatedBy: row.updatedBy as UserId,
  });
}

@Injectable()
export class PrismaCanvasElementRepository implements CanvasElementRepository {
  constructor(private readonly tx: PrismaTransactionManager) {}

  async findByIds(boardId: string, ids: readonly string[]): Promise<CanvasElement[]> {
    if (ids.length === 0) return [];
    const rows = await this.tx.executor.canvasElement.findMany({
      where: { boardId, id: { in: [...ids] } },
    });
    return rows.map(elementFromRow);
  }

  async existsOnOtherBoard(boardId: string, ids: readonly string[]): Promise<boolean> {
    if (ids.length === 0) return false;
    const count = await this.tx.executor.canvasElement.count({
      where: { id: { in: [...ids] }, boardId: { not: boardId } },
    });
    return count > 0;
  }

  async findConnectorsAttachedTo(
    boardId: string,
    elementIds: readonly ElementId[],
  ): Promise<CanvasElement[]> {
    if (elementIds.length === 0) return [];
    const rows = await this.tx.executor.canvasElement.findMany({
      where: {
        boardId,
        type: 'CONNECTOR',
        deletedAt: null,
        OR: elementIds.flatMap((id) => [
          { properties: { path: ['source', 'elementId'], equals: id } },
          { properties: { path: ['target', 'elementId'], equals: id } },
        ]),
      },
    });
    return rows.map(elementFromRow);
  }

  async findLiveChildren(boardId: string, parentIds: readonly string[]): Promise<CanvasElement[]> {
    if (parentIds.length === 0) return [];
    const rows = await this.tx.executor.canvasElement.findMany({
      where: { boardId, deletedAt: null, parentId: { in: [...parentIds] } },
    });
    return rows.map(elementFromRow);
  }

  async saveAll(elements: readonly CanvasElement[]): Promise<void> {
    for (const element of elements) {
      const { properties, ...data } = element.toSnapshot();
      const row = { ...data, properties: properties as Prisma.InputJsonObject };
      await this.tx.executor.canvasElement.upsert({
        where: { id: row.id },
        create: row,
        update: row,
      });
    }
  }
}

@Injectable()
export class PrismaBoardRevisions implements BoardRevisions {
  constructor(private readonly tx: PrismaTransactionManager) {}

  async lock(boardId: string, now: Date): Promise<bigint> {
    if (!this.tx.inTransaction) throw new Error('BoardRevisions.lock requires a transaction');
    const db = this.tx.executor;
    // Boards created before the first commit have no state row yet.
    await db.$executeRaw`
      INSERT INTO board_canvas_states (board_id, revision, updated_at)
      VALUES (${boardId}::uuid, 0, ${now})
      ON CONFLICT (board_id) DO NOTHING`;
    const rows = await db.$queryRaw<{ revision: bigint }[]>`
      SELECT revision FROM board_canvas_states WHERE board_id = ${boardId}::uuid FOR UPDATE`;
    return rows[0]?.revision ?? 0n;
  }

  async advance(boardId: string, revision: bigint, now: Date): Promise<void> {
    await this.tx.executor.boardCanvasState.update({
      where: { boardId },
      data: { revision, updatedAt: now },
    });
  }
}

@Injectable()
export class PrismaOperationJournal implements OperationJournal {
  constructor(private readonly tx: PrismaTransactionManager) {}

  async find(boardId: string, operationId: string): Promise<JournalEntry | null> {
    const row = await this.tx.executor.boardOperation.findUnique({
      where: { boardId_operationId: { boardId, operationId } },
    });
    if (!row) return null;
    const { id: _id, actorId, ...rest } = row;
    return { ...rest, actorId: actorId as UserId };
  }

  async append(entry: JournalEntry): Promise<void> {
    await this.tx.executor.boardOperation.create({
      data: {
        ...entry,
        id: crypto.randomUUID(),
        payload: entry.payload as Prisma.InputJsonValue,
        result: entry.result as Prisma.InputJsonValue,
      },
    });
  }
}
