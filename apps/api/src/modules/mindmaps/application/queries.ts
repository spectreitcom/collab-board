import {
  MAX_OPERATIONS_PAGE,
  type MindMapChangesResponse,
  type MindMapSnapshot,
} from '@board/contracts';
import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';

import { MindMapAccess } from './mindmap-access';
import { MIND_MAP_READ_MODEL, type MindMapReadModel } from './ports';

export class GetMindMapSnapshotQuery {
  constructor(
    readonly userId: string,
    readonly boardId: string,
  ) {}
}

/** Live topics and settings at one consistent revision. */
@QueryHandler(GetMindMapSnapshotQuery)
export class GetMindMapSnapshotHandler implements IQueryHandler<
  GetMindMapSnapshotQuery,
  MindMapSnapshot
> {
  constructor(
    private readonly access: MindMapAccess,
    @Inject(MIND_MAP_READ_MODEL) private readonly readModel: MindMapReadModel,
  ) {}

  async execute(query: GetMindMapSnapshotQuery): Promise<MindMapSnapshot> {
    const { boardId } = await this.access.requireViewable(query.boardId, query.userId);
    const { revision, settings, topics } = await this.readModel.snapshot(boardId);
    // Structure arrays are filled in MM3 Task 2.
    return {
      boardId,
      revision: revision.toString(),
      settings,
      topics,
      relationships: [],
      boundaries: [],
      summaries: [],
    };
  }
}

export class GetMindMapChangesQuery {
  constructor(
    readonly userId: string,
    readonly boardId: string,
    readonly afterRevision: bigint,
    readonly limit: number = MAX_OPERATIONS_PAGE,
  ) {}
}

/** Committed batches after a revision, for catching up on others' changes. */
@QueryHandler(GetMindMapChangesQuery)
export class GetMindMapChangesHandler implements IQueryHandler<
  GetMindMapChangesQuery,
  MindMapChangesResponse
> {
  constructor(
    private readonly access: MindMapAccess,
    @Inject(MIND_MAP_READ_MODEL) private readonly readModel: MindMapReadModel,
  ) {}

  async execute(query: GetMindMapChangesQuery): Promise<MindMapChangesResponse> {
    const { boardId } = await this.access.requireViewable(query.boardId, query.userId);
    const limit = Math.min(Math.max(query.limit, 1), MAX_OPERATIONS_PAGE);
    const { revision, operations } = await this.readModel.changes(
      boardId,
      query.afterRevision,
      limit + 1,
    );
    return {
      boardId,
      revision: revision.toString(),
      operations: operations.slice(0, limit),
      hasMore: operations.length > limit,
    };
  }
}
