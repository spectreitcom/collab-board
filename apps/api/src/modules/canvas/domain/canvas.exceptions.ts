import { DomainException } from '../../../shared/domain';

/** Also returned when the caller cannot see the board, so boards are not revealed. */
export class CanvasBoardNotFoundException extends DomainException {
  readonly reason = 'BOARD_NOT_FOUND';
  readonly category = 'NOT_FOUND' as const;
  constructor() {
    super('Board not found');
  }
}

/** The board is not a whiteboard (e.g. a mind map), so it has no canvas. */
export class CanvasWrongBoardKindException extends DomainException {
  readonly reason = 'WRONG_BOARD_KIND';
  readonly category = 'CONFLICT' as const;
  constructor() {
    super('This board is not a whiteboard');
  }
}

export class CanvasEditDeniedException extends DomainException {
  readonly reason = 'BOARD_PERMISSION_DENIED';
  readonly category = 'FORBIDDEN' as const;
  constructor() {
    super('You are not allowed to edit this board');
  }
}

export class InvalidElementException extends DomainException {
  readonly reason = 'INVALID_ELEMENT';
  readonly category = 'RULE_VIOLATION' as const;
  constructor(
    message: string,
    readonly elementId: string,
  ) {
    super(message);
  }
}

export class UnsupportedElementTypeException extends DomainException {
  readonly reason = 'UNSUPPORTED_ELEMENT_TYPE';
  readonly category = 'RULE_VIOLATION' as const;
  constructor(type: string) {
    super(`Elements of type ${type} are not supported yet`);
  }
}

/** Spec 10.13: "Locked elements cannot be modified by normal editing operations." */
export class ElementLockedException extends DomainException {
  readonly reason = 'ELEMENT_LOCKED';
  readonly category = 'RULE_VIOLATION' as const;
  constructor(readonly elementId: string) {
    super('The element is locked; unlock it first');
  }
}

/** Spec 10.13: "Deleted elements cannot be modified." */
export class ElementDeletedException extends DomainException {
  readonly reason = 'ELEMENT_DELETED';
  readonly category = 'VERSION_CONFLICT' as const;
  constructor(readonly elementId: string) {
    super('The element has been deleted');
  }
}

export class ElementNotDeletedException extends DomainException {
  readonly reason = 'ELEMENT_NOT_DELETED';
  readonly category = 'RULE_VIOLATION' as const;
  constructor(readonly elementId: string) {
    super('Only deleted elements can be restored');
  }
}

/** Optimistic concurrency (spec 10.13, ADR-009): the element changed since the client last saw it. */
export class ElementVersionConflictException extends DomainException {
  readonly reason = 'ELEMENT_VERSION_CONFLICT';
  readonly category = 'VERSION_CONFLICT' as const;
  constructor(readonly elementId: string) {
    super('The element was changed by someone else');
  }
}

/** An element id already used — on this board (a client bug) or elsewhere (never revealed). */
export class ElementIdTakenException extends DomainException {
  readonly reason = 'ELEMENT_ID_TAKEN';
  readonly category = 'CONFLICT' as const;
  constructor() {
    super('An element with this id already exists');
  }
}

/** Spec 10.13: "Connectors cannot reference elements from another board." */
export class ConnectorEndpointNotFoundException extends DomainException {
  readonly reason = 'CONNECTOR_ENDPOINT_NOT_FOUND';
  readonly category = 'RULE_VIOLATION' as const;
  constructor(readonly elementId: string) {
    super('A connector references an element that is not on this board');
  }
}

/**
 * Spec 10.13: parents are groups or frames of the same board, frames are never nested, and parent-child
 * relationships are never circular.
 */
export class InvalidParentException extends DomainException {
  readonly reason = 'INVALID_PARENT';
  readonly category = 'RULE_VIOLATION' as const;
  constructor(
    message: string,
    readonly elementId: string,
  ) {
    super(message);
  }
}

/** The operation id was already used by another user on this board. */
export class OperationIdReusedException extends DomainException {
  readonly reason = 'OPERATION_ID_REUSED';
  readonly category = 'CONFLICT' as const;
  constructor() {
    super('This operation id has already been used');
  }
}
