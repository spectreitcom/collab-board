import type {
  BackgroundPattern,
  BranchColoring,
  LineStyle,
  MapFontFamily,
  MapLineWidth,
  MapSpacing,
  MarkerId,
  RelationshipArrow,
  RelationshipControls,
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
  type MindMapContent,
  type MindMapJournal,
  type MindMapJournalEntry,
  type MindMapJournalResult,
  type MindMapLayoutName,
  type MindMapRepository,
  compareSiblings,
  Relationship,
  type RelationshipRepository,
  Topic,
  TopicRange,
  type TopicRangeKind,
  type TopicRangeRepository,
  type TopicRepository,
  type TopicSide,
} from '../domain';

/** Depth cap of the recursive ancestor/descendant walks (the map holds at most 10 000 topics). */
const MAX_TREE_DEPTH = 10_000;

type TopicRow = NonNullable<
  Awaited<ReturnType<PrismaTransactionManager['executor']['mindMapTopic']['findUnique']>>
>;

type Executor = PrismaTransactionManager['executor'];
type RelationshipRow = NonNullable<
  Awaited<ReturnType<Executor['mindMapRelationship']['findUnique']>>
>;
type RangeRow = NonNullable<Awaited<ReturnType<Executor['mindMapRange']['findUnique']>>>;

/** Rows are written only through the domain, so stored values are valid. */
export function topicFromRow(row: TopicRow): Topic {
  const { floatingX, floatingY, ...rest } = row;
  return Topic.restore({
    ...rest,
    floatingPosition:
      floatingX === null || floatingY === null ? null : { x: floatingX, y: floatingY },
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

function relationshipFromRow(row: RelationshipRow): Relationship {
  return Relationship.restore({
    ...row,
    controls: row.controls as RelationshipControls,
    startArrow: row.startArrow as RelationshipArrow,
    endArrow: row.endArrow as RelationshipArrow,
  });
}

function rangeFromRow(row: RangeRow): TopicRange {
  return TopicRange.restore({
    ...row,
    kind: row.kind as TopicRangeKind,
    memberIds: row.memberIds ?? [],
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

  async liveContent(boardId: string): Promise<MindMapContent> {
    const db = this.tx.executor;
    const live = { boardId, deletedAt: null };
    const [topics, relationships, ranges] = [
      await db.mindMapTopic.findMany({ where: live }),
      await db.mindMapRelationship.findMany({ where: live, orderBy: { createdAt: 'asc' } }),
      await db.mindMapRange.findMany({ where: live, orderBy: { createdAt: 'asc' } }),
    ];
    return {
      topics: topics.map(topicFromRow),
      relationships: relationships.map(relationshipFromRow),
      ranges: ranges.map(rangeFromRow),
    };
  }

  async copyMap(map: MindMap, content: MindMapContent): Promise<void> {
    if (!this.tx.inTransaction) throw new Error('MindMapRepository.copyMap requires a transaction');
    const db = this.tx.executor;
    await db.mindMap.create({ data: map.toSnapshot() });
    for (const rows of chunks(content.topics.map(topicToRow)))
      await db.mindMapTopic.createMany({ data: rows });
    for (const rows of chunks(content.relationships.map((r) => r.toSnapshot())))
      await db.mindMapRelationship.createMany({ data: rows });
    for (const rows of chunks(content.ranges.map((r) => r.toSnapshot())))
      await db.mindMapRange.createMany({ data: rows });
  }
}

/** Rows per bulk insert: well below PostgreSQL's 65 535 bind parameters (a topic row has about 25 columns). */
const INSERT_CHUNK = 1_000;

function chunks<T>(rows: readonly T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += INSERT_CHUNK) out.push(rows.slice(i, i + INSERT_CHUNK));
  return out;
}

function topicToRow(topic: Topic) {
  const { floatingPosition, ...row } = topic.toSnapshot();
  return {
    ...row,
    image: toJson(row.image),
    floatingX: floatingPosition?.x ?? null,
    floatingY: floatingPosition?.y ?? null,
  };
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

  async liveChildrenOrdered(boardId: string, parentId: string): Promise<Topic[]> {
    const rows = await this.tx.executor.mindMapTopic.findMany({
      where: { boardId, parentId, deletedAt: null },
    });
    // Sorted here: the database collation may not compare order keys by code units.
    return rows.map(topicFromRow).sort(compareSiblings);
  }

  countLive(boardId: string): Promise<number> {
    return this.tx.executor.mindMapTopic.count({ where: { boardId, deletedAt: null } });
  }

  async liveReferencesImage(boardId: string, assetId: string): Promise<boolean> {
    const row = await this.tx.executor.mindMapTopic.findFirst({
      where: { boardId, deletedAt: null, image: { path: ['assetId'], equals: assetId } },
      select: { id: true },
    });
    return row !== null;
  }

  async saveAll(topics: readonly Topic[]): Promise<void> {
    for (const topic of topics) {
      const row = topicToRow(topic);
      const { id: _id, boardId: _boardId, ...changeable } = row;
      await this.tx.executor.mindMapTopic.upsert({
        where: { boardId_id: { boardId: row.boardId, id: row.id } },
        create: row,
        update: changeable,
      });
    }
  }
}

@Injectable()
export class PrismaRelationshipRepository implements RelationshipRepository {
  constructor(private readonly tx: PrismaTransactionManager) {}

  async findByIds(boardId: string, ids: readonly string[]): Promise<Relationship[]> {
    if (ids.length === 0) return [];
    const rows = await this.tx.executor.mindMapRelationship.findMany({
      where: { boardId, id: { in: [...ids] } },
    });
    return rows.map(relationshipFromRow);
  }

  async findLiveTouching(boardId: string, topicIds: readonly string[]): Promise<Relationship[]> {
    if (topicIds.length === 0) return [];
    const ids = [...topicIds];
    const rows = await this.tx.executor.mindMapRelationship.findMany({
      where: {
        boardId,
        deletedAt: null,
        OR: [{ fromTopicId: { in: ids } }, { toTopicId: { in: ids } }],
      },
    });
    return rows.map(relationshipFromRow);
  }

  countLive(boardId: string): Promise<number> {
    return this.tx.executor.mindMapRelationship.count({ where: { boardId, deletedAt: null } });
  }

  async saveAll(relationships: readonly Relationship[]): Promise<void> {
    for (const relationship of relationships) {
      const row = relationship.toSnapshot();
      const { id: _id, boardId: _boardId, ...changeable } = row;
      await this.tx.executor.mindMapRelationship.upsert({
        where: { boardId_id: { boardId: row.boardId, id: row.id } },
        create: row,
        update: changeable,
      });
    }
  }
}

@Injectable()
export class PrismaTopicRangeRepository implements TopicRangeRepository {
  constructor(private readonly tx: PrismaTransactionManager) {}

  async findByIds(boardId: string, ids: readonly string[]): Promise<TopicRange[]> {
    if (ids.length === 0) return [];
    const rows = await this.tx.executor.mindMapRange.findMany({
      where: { boardId, id: { in: [...ids] } },
    });
    return rows.map(rangeFromRow);
  }

  async findLiveByParents(
    boardId: string,
    parentTopicIds: readonly string[],
  ): Promise<TopicRange[]> {
    if (parentTopicIds.length === 0) return [];
    const rows = await this.tx.executor.mindMapRange.findMany({
      where: { boardId, deletedAt: null, parentTopicId: { in: [...parentTopicIds] } },
    });
    return rows.map(rangeFromRow);
  }

  async saveAll(ranges: readonly TopicRange[]): Promise<void> {
    for (const range of ranges) {
      const row = range.toSnapshot();
      const { id: _id, boardId: _boardId, ...changeable } = row;
      await this.tx.executor.mindMapRange.upsert({
        where: { boardId_id: { boardId: row.boardId, id: row.id } },
        create: row,
        update: changeable,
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
