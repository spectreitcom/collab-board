import type { DomainEvent } from '../../../shared/domain';

abstract class SharingEvent implements DomainEvent {
  abstract readonly eventName: string;
  abstract readonly aggregateType: string;
  constructor(
    readonly id: string,
    readonly boardId: string,
    readonly actorId: string,
    readonly occurredAt: Date,
  ) {}
  get aggregateId(): string {
    return this.id;
  }
}

/** An e-mail address was invited to a board (spec 12 CreateBoardInvitation). Never carries the token. */
export class BoardInvitationCreated extends SharingEvent {
  readonly eventName = 'boards.board-invitation-created';
  readonly aggregateType = 'BoardInvitation';
  constructor(
    id: string,
    boardId: string,
    actorId: string,
    occurredAt: Date,
    readonly email: string,
    readonly role: string,
  ) {
    super(id, boardId, actorId, occurredAt);
  }
}

/** `actorId` is the user who accepted. */
export class BoardInvitationAccepted extends SharingEvent {
  readonly eventName = 'boards.board-invitation-accepted';
  readonly aggregateType = 'BoardInvitation';
}

export class ShareLinkCreated extends SharingEvent {
  readonly eventName = 'boards.share-link-created';
  readonly aggregateType = 'ShareLink';
  constructor(
    id: string,
    boardId: string,
    actorId: string,
    occurredAt: Date,
    readonly role: string,
  ) {
    super(id, boardId, actorId, occurredAt);
  }
}

export class ShareLinkRevoked extends SharingEvent {
  readonly eventName = 'boards.share-link-revoked';
  readonly aggregateType = 'ShareLink';
}
