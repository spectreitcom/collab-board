import { DomainException } from '../../../shared/domain';

export class InvalidBoardNameException extends DomainException {
  readonly reason = 'INVALID_BOARD_NAME';
  readonly category = 'RULE_VIOLATION' as const;
}

/** Also returned when the caller has no access, so private boards are not revealed. */
export class BoardNotFoundException extends DomainException {
  readonly reason = 'BOARD_NOT_FOUND';
  readonly category = 'NOT_FOUND' as const;
  constructor() {
    super('Board not found');
  }
}

export class BoardPermissionDeniedException extends DomainException {
  readonly reason = 'BOARD_PERMISSION_DENIED';
  readonly category = 'FORBIDDEN' as const;
  constructor(action: string) {
    super(`You are not allowed to ${action}`);
  }
}

export class BoardArchivedException extends DomainException {
  readonly reason = 'BOARD_ARCHIVED';
  readonly category = 'RULE_VIOLATION' as const;
  constructor() {
    super('Archived boards are read-only; restore the board first');
  }
}

export class BoardVersionConflictException extends DomainException {
  readonly reason = 'BOARD_VERSION_CONFLICT';
  readonly category = 'VERSION_CONFLICT' as const;
  constructor(readonly currentVersion: number) {
    super('The board was changed by someone else; reload and try again');
  }
}

export class UnsupportedBoardVisibilityException extends DomainException {
  readonly reason = 'UNSUPPORTED_BOARD_VISIBILITY';
  readonly category = 'RULE_VIOLATION' as const;
  constructor() {
    super('Share links are not available yet');
  }
}

/** Listing boards of a workspace the caller is not a member of; same response as the Workspaces module gives. */
export class BoardWorkspaceNotFoundException extends DomainException {
  readonly reason = 'WORKSPACE_NOT_FOUND';
  readonly category = 'NOT_FOUND' as const;
  constructor() {
    super('Workspace not found');
  }
}
