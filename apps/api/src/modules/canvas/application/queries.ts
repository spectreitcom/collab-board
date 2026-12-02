import {
  type CanvasChangesResponse,
  type CanvasSnapshot,
  MAX_OPERATIONS_PAGE,
} from '@board/contracts';
import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';

import { CanvasAccess } from './canvas-access';
import { CANVAS_READ_MODEL, type CanvasReadModel } from './ports';

export class GetCanvasSnapshotQuery {
  constructor(
    readonly userId: string,
    readonly boardId: string,
  ) {}
}

/** GetCanvasSnapshotQuery (spec 10.11): live elements at one consistent revision. */
@QueryHandler(GetCanvasSnapshotQuery)
export class GetCanvasSnapshotHandler implements IQueryHandler<
  GetCanvasSnapshotQuery,
  CanvasSnapshot
> {
  constructor(
    private readonly access: CanvasAccess,
    @Inject(CANVAS_READ_MODEL) private readonly readModel: CanvasReadModel,
  ) {}

  async execute(query: GetCanvasSnapshotQuery): Promise<CanvasSnapshot> {
    const { boardId } = await this.access.requireViewable(query.boardId, query.userId);
    const { revision, elements } = await this.readModel.snapshot(boardId);
    return { boardId, revision: revision.toString(), elements };
  }
}

export class GetCanvasChangesQuery {
  constructor(
    readonly userId: string,
    readonly boardId: string,
    readonly afterRevision: bigint,
    readonly limit: number = MAX_OPERATIONS_PAGE,
  ) {}
}

/** GetCanvasChangesQuery (spec 10.11): committed batches after a revision, for replay after reconnecting. */
@QueryHandler(GetCanvasChangesQuery)
export class GetCanvasChangesHandler implements IQueryHandler<
  GetCanvasChangesQuery,
  CanvasChangesResponse
> {
  constructor(
    private readonly access: CanvasAccess,
    @Inject(CANVAS_READ_MODEL) private readonly readModel: CanvasReadModel,
  ) {}

  async execute(query: GetCanvasChangesQuery): Promise<CanvasChangesResponse> {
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

export class GetCanvasRevisionQuery {
  constructor(
    readonly userId: string,
    readonly boardId: string,
  ) {}
}

/** The board's current canvas revision (decimal string), for viewers. */
@QueryHandler(GetCanvasRevisionQuery)
export class GetCanvasRevisionHandler implements IQueryHandler<GetCanvasRevisionQuery, string> {
  constructor(
    private readonly access: CanvasAccess,
    @Inject(CANVAS_READ_MODEL) private readonly readModel: CanvasReadModel,
  ) {}

  async execute(query: GetCanvasRevisionQuery): Promise<string> {
    const { boardId } = await this.access.requireViewable(query.boardId, query.userId);
    return (await this.readModel.revision(boardId)).toString();
  }
}
