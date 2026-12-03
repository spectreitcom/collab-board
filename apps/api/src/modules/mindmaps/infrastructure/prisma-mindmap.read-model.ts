import {
  type CommittedMindMapOperation,
  MindMapBoundarySchema,
  type MindMapOperation,
  MindMapRelationshipSchema,
  MindMapSettingsSchema,
  type MindMapSnapshot,
  MindMapSummarySchema,
  type MindMapTopic,
  MindMapTopicSchema,
} from '@board/contracts';
import { Injectable } from '@nestjs/common';

import { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service';
import {
  isoDates,
  journalSettingsToView,
  journalStructureToViews,
  journalTopicsToViews,
} from '../application/views';
import type { MindMapReadModel } from '../application/ports';
import type { MindMapJournalResult } from '../domain';

const ROOT_TITLE = 'Central Topic';

@Injectable()
export class PrismaMindMapReadModel implements MindMapReadModel {
  constructor(private readonly prisma: PrismaService) {}

  /** REPEATABLE READ: the revision, settings, topics and structure come from the same database snapshot. */
  snapshot(
    boardId: string,
  ): Promise<{ revision: bigint } & Omit<MindMapSnapshot, 'boardId' | 'revision'>> {
    return this.prisma.$transaction(
      async (db) => {
        const map = await db.mindMap.findUnique({ where: { boardId } });
        if (!map) {
          return {
            revision: 0n,
            settings: MindMapSettingsSchema.parse({ layout: 'MAP', version: 1 }),
            topics: [await this.virtualRoot(db, boardId)],
            relationships: [],
            boundaries: [],
            summaries: [],
          };
        }
        const live = { boardId, deletedAt: null };
        const rows = await db.mindMapTopic.findMany({
          where: live,
          orderBy: [{ orderKey: 'asc' }, { id: 'asc' }],
        });
        const relationships = await db.mindMapRelationship.findMany({
          where: live,
          orderBy: { createdAt: 'asc' },
        });
        const ranges = await db.mindMapRange.findMany({
          where: live,
          orderBy: { createdAt: 'asc' },
        });
        return {
          revision: map.revision,
          settings: MindMapSettingsSchema.parse({
            layout: map.layout,
            theme: map.theme,
            branchColoring: map.branchColoring,
            lineStyle: map.lineStyle,
            spacing: map.spacing,
            lineWidth: map.lineWidth,
            taperedBranches: map.taperedBranches,
            fontFamily: map.fontFamily,
            backgroundPattern: map.backgroundPattern,
            version: map.version,
          }),
          topics: rows.map(({ floatingX, floatingY, ...row }) =>
            MindMapTopicSchema.parse({
              ...row,
              // Rows inserted without the MM2 columns (or before them) may hold NULL arrays (as in `topicFromRow`).
              markers: row.markers ?? [],
              labels: row.labels ?? [],
              floatingPosition:
                floatingX === null || floatingY === null ? null : { x: floatingX, y: floatingY },
              ...isoDates(row),
            }),
          ),
          relationships: relationships.map((row) =>
            MindMapRelationshipSchema.parse({ ...row, ...isoDates(row) }),
          ),
          boundaries: ranges
            .filter((row) => row.kind === 'BOUNDARY')
            .map((row) => MindMapBoundarySchema.parse({ ...row, ...isoDates(row) })),
          summaries: ranges
            .filter((row) => row.kind === 'SUMMARY')
            .map((row) => MindMapSummarySchema.parse({ ...row, ...isoDates(row) })),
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
            const result = row.result as unknown as MindMapJournalResult;
            return {
              operationId: row.operationId,
              revision: row.revision.toString(),
              actorId: row.actorId,
              clientId: row.clientId,
              // A COPY entry (start of a duplicated map) has an object payload and no client operations.
              operations: Array.isArray(row.payload) ? (row.payload as MindMapOperation[]) : [],
              topics: journalTopicsToViews(result.topics),
              ...journalStructureToViews(result),
              settings: journalSettingsToView(result.settings),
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
    return MindMapTopicSchema.parse({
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
    });
  }
}
