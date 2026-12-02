import { DomainException } from '../../../shared/domain';

/** Also used when the caller cannot see the board, so boards are not revealed. */
export class BoardRoomNotFoundException extends DomainException {
  readonly reason = 'BOARD_NOT_FOUND';
  readonly category = 'NOT_FOUND' as const;
  constructor() {
    super('Board not found');
  }
}

/** Boards of other kinds (e.g. mind maps) have no real-time room yet; only whiteboards do. */
export class BoardRoomWrongKindException extends DomainException {
  readonly reason = 'WRONG_BOARD_KIND';
  readonly category = 'CONFLICT' as const;
  constructor() {
    super('This board has no real-time room');
  }
}

/** The connection's session was revoked or expired; the client must reconnect after signing in again. */
export class ConnectionSessionEndedException extends DomainException {
  readonly reason = 'SESSION_ENDED';
  readonly category = 'UNAUTHENTICATED' as const;
  constructor() {
    super('The session has ended; sign in again');
  }
}

/** Collaboration events (cursor, selection, sync) require joining the board room first. */
export class NotInBoardRoomException extends DomainException {
  readonly reason = 'NOT_IN_BOARD_ROOM';
  readonly category = 'FORBIDDEN' as const;
  constructor() {
    super('Join the board first');
  }
}
