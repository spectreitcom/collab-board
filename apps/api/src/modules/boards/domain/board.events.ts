import type { DomainEvent, UserId } from '../../../shared/domain';
import type { BoardId } from './board-ids';
import type { BoardKind, BoardVisibility } from './board';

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
  constructor(
    boardId: BoardId,
    workspaceId: string,
    actorId: UserId,
    occurredAt: Date,
    readonly kind: BoardKind,
  ) {
    super(boardId, workspaceId, actorId, occurredAt);
  }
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
    readonly kind: BoardKind,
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

/** How a permission was given: by a manager, by accepting an invitation, or through a share link (ADR-018). */
export type PermissionSource = 'DIRECT' | 'INVITATION' | 'SHARE_LINK';

abstract class BoardPermissionEvent extends BoardEvent {
  constructor(
    boardId: BoardId,
    workspaceId: string,
    actorId: UserId,
    occurredAt: Date,
    readonly userId: string,
    readonly role: string | null,
    readonly source: PermissionSource = 'DIRECT',
  ) {
    super(boardId, workspaceId, actorId, occurredAt);
  }
}
/** A user was given a role on the board (spec 12 GrantBoardPermission). */
export class BoardPermissionGranted extends BoardPermissionEvent {
  readonly eventName = 'boards.board-permission-granted';
}
export class BoardPermissionChanged extends BoardPermissionEvent {
  readonly eventName = 'boards.board-permission-changed';
}
/** `role` is null: the explicit permission was removed. */
export class BoardPermissionRevoked extends BoardPermissionEvent {
  readonly eventName = 'boards.board-permission-revoked';
}
