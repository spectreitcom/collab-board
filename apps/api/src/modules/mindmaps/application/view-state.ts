import type { MindMapViewState } from '@board/contracts';
import { Inject } from '@nestjs/common';
import {
  CommandHandler,
  type ICommandHandler,
  type IQueryHandler,
  QueryHandler,
} from '@nestjs/cqrs';

import { CLOCK, type Clock } from '../../../shared/application';
import { TOPIC_REPOSITORY, type TopicRepository } from '../domain';
import { MindMapAccess } from './mindmap-access';
import { VIEW_STATE_STORE, type MindMapViewStateStore } from './ports';

export class GetMindMapViewStateQuery {
  constructor(
    readonly userId: string,
    readonly boardId: string,
  ) {}
}

/** The caller's own view state (collapsed topics); any viewer has one. */
@QueryHandler(GetMindMapViewStateQuery)
export class GetMindMapViewStateHandler implements IQueryHandler<
  GetMindMapViewStateQuery,
  MindMapViewState
> {
  constructor(
    private readonly access: MindMapAccess,
    @Inject(VIEW_STATE_STORE) private readonly store: MindMapViewStateStore,
  ) {}

  async execute(query: GetMindMapViewStateQuery): Promise<MindMapViewState> {
    const { boardId } = await this.access.requireViewable(query.boardId, query.userId);
    return { collapsed: await this.store.get(boardId, query.userId) };
  }
}

export class SaveMindMapViewStateCommand {
  constructor(
    readonly userId: string,
    readonly boardId: string,
    readonly collapsed: readonly string[],
  ) {}
}

/**
 * Saves the caller's view state. Folding is not document content: viewers may fold, nothing is versioned or
 * journaled. Ids that are not topics of this map (deleted ones count, so a restore keeps them folded) are dropped.
 */
@CommandHandler(SaveMindMapViewStateCommand)
export class SaveMindMapViewStateHandler implements ICommandHandler<SaveMindMapViewStateCommand> {
  constructor(
    private readonly access: MindMapAccess,
    @Inject(TOPIC_REPOSITORY) private readonly topics: TopicRepository,
    @Inject(VIEW_STATE_STORE) private readonly store: MindMapViewStateStore,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: SaveMindMapViewStateCommand): Promise<void> {
    const { boardId } = await this.access.requireViewable(command.boardId, command.userId);
    const requested = [...new Set(command.collapsed)];
    const known = new Set(
      (await this.topics.findByIds(boardId, requested, { includeDeleted: true })).map((t) => t.id),
    );
    const collapsed = requested.filter((id) => known.has(id));
    await this.store.put(boardId, command.userId, collapsed, this.clock.now());
  }
}
