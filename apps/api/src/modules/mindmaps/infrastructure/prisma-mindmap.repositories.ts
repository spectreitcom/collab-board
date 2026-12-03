import type {
  BackgroundPattern,
  BranchColoring,
  LineStyle,
  MapFontFamily,
  MapLineWidth,
  MapSpacing,
  MarkerId,
  ThemeId,
  TopicImage,
  TopicStyle,
} from '@board/contracts';
import { Injectable } from '@nestjs/common';

import { Prisma } from '../../../generated/prisma/client';
import type { UserId } from '../../../shared/domain';
import { PrismaTransactionManager } from '../../../shared/infrastructure/prisma/prisma-transaction-manager';
import type { MindMapViewStateStore } from '../application/ports';
import {
  type AncestorChain,
  MindMap,
  type MindMapJournal,
  type MindMapJournalEntry,
  type MindMapJournalResult,
  type MindMapLayoutName,
  type MindMapRepository,
  Topic,
  type TopicRepository,
  type TopicSide,
} from '../domain';

/** Depth cap of the recursive ancestor/descendant walks (the map holds at most 10 000 topics). */
const MAX_TREE_DEPTH = 10_000;

type TopicRow = NonNullable<
  Awaited<ReturnType<PrismaTransactionManager['executor']['mindMapTopic']['findUnique']>>
>;

/** Rows are written only through the domain, so stored values are valid. */
export function topicFromRow(row: TopicRow): Topic {
  return Topic.restore({
    ...row,
    side: row.side as TopicSide | null,
    // Rows inserted without the MM2 columns (or before them) carry the column defaults; arrays may be NULL.
    markers: (row.markers ?? []) as MarkerId[],
    labels: row.labels ?? [],
    image: row.image as TopicImage | null,
    style: row.style as TopicStyle,
    createdBy: row.createdBy as UserId,
    updatedBy: row.updatedBy as UserId,
  });
}

/** `null` image is SQL NULL, not the JSON value null. */
function toJson(image: TopicImage | null): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return image ?? Prisma.DbNull;
}

@Injectable()
export class PrismaMindMapRepository implements MindMapRepository {
  constructor(private readonly tx: PrismaTransactionManager) {}

  async lock(boardId: string, now: Date): Promise<MindMap> {
    if (!this.tx.inTransaction) throw new Error('MindMapRepository.lock requires a transaction');
    const db = this.tx.executor;
    // Boards created before the first commit have no map row and no root topic yet.
    await db.$executeRaw`
      INSERT INTO mind_maps (board_id, revision, layout, version, updated_at)
      VALUES (${boardId}::uuid, 0, 'MAP', 1, ${now})
      ON CONFLICT (board_id) DO NOTHING`;
    await db.$executeRaw`
      INSERT INTO mind_map_topics
        (id, board_id, parent_id, order_key, side, title, version, created_by, updated_by, created_at, updated_at)
      SELECT b.id, b.id, NULL, 'a0', NULL, 'Central Topic', 1, b.owner_id, b.owner_id, b.created_at, b.created_at
      FROM boards b WHERE b.id = ${boardId}::uuid
      ON CONFLICT (board_id, id) DO NOTHING`;
    const rows = await db.$queryRaw<
      {
        revision: bigint;
        layout: string;
        theme: string;
        branch_coloring: string;
        line_style: string;
        spacing: string;
        line_width: string;
        tapered_branches: boolean;
        font_family: string;
        background_pattern: string;
        version: number;
        updated_at: Date;
      }[]
    >`
      SELECT revision, layout, theme, branch_coloring, line_style, spacing, line_width, tapered_branches, font_family, background_pattern, version, updated_at FROM mind_maps WHERE board_id = ${boardId}::uuid FOR UPDATE`;
    const row = rows[0];
    if (!row) throw new Error(`Mind map of board ${boardId} could not be locked`);
    // Every later operation relies on the root; a map without one must never be committed to.
    const roots = await db.$queryRaw<{ id: string }[]>`
      SELECT id FROM mind_map_topics
      WHERE board_id = ${boardId}::uuid AND id = ${boardId}::uuid AND parent_id IS NULL`;
    if (roots.length === 0) throw new Error(`Mind map of board ${boardId} has no root topic`);
    return MindMap.restore({
      boardId,
      revision: row.revision,
      layout: row.layout as MindMapLayoutName,
      theme: row.theme as ThemeId,
      branchColoring: row.branch_coloring as BranchColoring,
      lineStyle: row.line_style as LineStyle,
      spacing: row.spacing as MapSpacing,
      lineWidth: row.line_width as MapLineWidth,
      taperedBranches: row.tapered_branches,
      fontFamily: row.font_family as MapFontFamily,
      backgroundPattern: row.background_pattern as BackgroundPattern,
      version: row.version,
      updatedAt: row.updated_at,
    });
  }

  async save(map: MindMap): Promise<void> {
    const { boardId, ...data } = map.toSnapshot();
    await this.tx.executor.mindMap.update({ where: { boardId }, data });
  }
}

@Injectable()
export class PrismaTopicRepository implements TopicRepository {
  constructor(private readonly tx: PrismaTransactionManager) {}

  async findByIds(
    boardId: string,
    ids: readonly string[],
    opts: { includeDeleted: boolean },
  ): Promise<Topic[]> {
    if (ids.length === 0) return [];
    const rows = await this.tx.executor.mindMapTopic.findMany({
      where: { boardId, id: { in: [...ids] }, ...(opts.includeDeleted ? {} : { deletedAt: null }) },
    });
    return rows.map(topicFromRow);
  }

  async ancestorChain(boardId: string, topicId: string): Promise<AncestorChain> {
    const rows = await this.tx.executor.$queryRaw<{ id: string; deleted_at: Date | null }[]>`
      WITH RECURSIVE chain AS (
        SELECT id, parent_id, deleted_at, 1 AS depth
        FROM mind_map_topics
        WHERE id = ${topicId}::uuid AND board_id = ${boardId}::uuid
        UNION ALL
        SELECT t.id, t.parent_id, t.deleted_at, c.depth + 1
        FROM mind_map_topics t
        JOIN chain c ON t.id = c.parent_id
        WHERE t.board_id = ${boardId}::uuid AND c.depth < ${MAX_TREE_DEPTH}
      )
      SELECT id, deleted_at FROM chain ORDER BY depth`;
    return rows.map((row) => ({ id: row.id, deletedAt: row.deleted_at }));
  }

  async liveDescendantIds(boardId: string, topicId: string): Promise<string[]> {
    const rows = await this.tx.executor.$queryRaw<{ id: string }[]>`
      WITH RECURSIVE tree AS (
        SELECT id, 1 AS depth
        FROM mind_map_topics
        WHERE parent_id = ${topicId}::uuid AND board_id = ${boardId}::uuid AND deleted_at IS NULL
        UNION ALL
        SELECT t.id, tree.depth + 1
        FROM mind_map_topics t
        JOIN tree ON t.parent_id = tree.id
        WHERE t.board_id = ${boardId}::uuid AND t.deleted_at IS NULL AND tree.depth < ${MAX_TREE_DEPTH}
      )
      SELECT id FROM tree`;
    return rows.map((row) => row.id);
  }

  countLive(boardId: string): Promise<number> {
    return this.tx.executor.mindMapTopic.count({ where: { boardId, deletedAt: null } });
  }

  async saveAll(topics: readonly Topic[]): Promise<void> {
    for (const topic of topics) {
      const row = topic.toSnapshot();
      const { id: _id, boardId: _boardId, ...changeable } = row;
      await this.tx.executor.mindMapTopic.upsert({
        where: { boardId_id: { boardId: row.boardId, id: row.id } },
        create: { ...row, image: toJson(row.image), style: row.style },
        update: { ...changeable, image: toJson(row.image), style: row.style },
      });
    }
  }
}

@Injectable()
export class PrismaMindMapJournal implements MindMapJournal {
  constructor(private readonly tx: PrismaTransactionManager) {}

  async find(boardId: string, operationId: string): Promise<MindMapJournalEntry | null> {
    const row = await this.tx.executor.mindMapOperation.findUnique({
      where: { boardId_operationId: { boardId, operationId } },
    });
    if (!row) return null;
    const { id: _id, actorId, result, ...rest } = row;
    return {
      ...rest,
      actorId: actorId as UserId,
      result: result as unknown as MindMapJournalResult,
    };
  }

  async append(entry: MindMapJournalEntry): Promise<void> {
    await this.tx.executor.mindMapOperation.create({
      data: {
        ...entry,
        id: crypto.randomUUID(),
        payload: entry.payload as Prisma.InputJsonValue,
        result: entry.result as unknown as Prisma.InputJsonValue,
      },
    });
  }
}

@Injectable()
export class PrismaMindMapViewStateStore implements MindMapViewStateStore {
  constructor(private readonly tx: PrismaTransactionManager) {}

  async get(boardId: string, userId: string): Promise<string[]> {
    const row = await this.tx.executor.mindMapViewState.findUnique({
      where: { boardId_userId: { boardId, userId } },
    });
    return row?.collapsed ?? [];
  }

  async put(boardId: string, userId: string, collapsed: string[], now: Date): Promise<void> {
    await this.tx.executor.mindMapViewState.upsert({
      where: { boardId_userId: { boardId, userId } },
      create: { boardId, userId, collapsed, updatedAt: now },
      update: { collapsed, updatedAt: now },
    });
  }
}
