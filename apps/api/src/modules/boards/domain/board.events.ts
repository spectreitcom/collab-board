import type { DomainEvent, UserId } from '../../../shared/domain';
import type { BoardId } from './board-ids';
import type { BoardVisibility } from './board';

abstract class BoardEvent implements DomainEvent {
  abstract readonly eventName: string;
  readonly aggregateType = 'Board';
  constructor(
    readonly boardId: BoardId,
    readonly workspaceId: string,
    readonly actorId: UserId,
    readonly occurredAt: Date,
  ) {}
  get aggregateId(): string {
    return this.boardId;
  }
}

export class BoardCreated extends BoardEvent {
  readonly eventName = 'boards.board-created';
}
export class BoardRenamed extends BoardEvent {
  readonly eventName = 'boards.board-renamed';
}
export class BoardVisibilityChanged extends BoardEvent {
  readonly eventName = 'boards.board-visibility-changed';
  constructor(
    boardId: BoardId,
    workspaceId: string,
    actorId: UserId,
    occurredAt: Date,
    readonly visibility: BoardVisibility,
  ) {
    super(boardId, workspaceId, actorId, occurredAt);
  }
}
export class BoardDuplicated extends BoardEvent {
  readonly eventName = 'boards.board-duplicated';
  constructor(
    boardId: BoardId,
    workspaceId: string,
    actorId: UserId,
    occurredAt: Date,
    readonly sourceBoardId: BoardId,
  ) {
    super(boardId, workspaceId, actorId, occurredAt);
  }
}
export class BoardArchived extends BoardEvent {
  readonly eventName = 'boards.board-archived';
}
export class BoardRestored extends BoardEvent {
  readonly eventName = 'boards.board-restored';
}
export class BoardDeleted extends BoardEvent {
  readonly eventName = 'boards.board-deleted';
}
