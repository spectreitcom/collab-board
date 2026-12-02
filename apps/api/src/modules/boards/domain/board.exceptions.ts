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

export class InvalidBoardRoleException extends DomainException {
  readonly reason = 'INVALID_BOARD_ROLE';
  readonly category = 'RULE_VIOLATION' as const;
  constructor() {
    super('Only the Editor, Commenter and Viewer roles can be granted');
  }
}

/** The owner's access comes from ownership and cannot be granted, changed or revoked. */
export class OwnerPermissionImmutableException extends DomainException {
  readonly reason = 'OWNER_PERMISSION_IMMUTABLE';
  readonly category = 'RULE_VIOLATION' as const;
  constructor() {
    super("The board owner's access cannot be changed");
  }
}

export class BoardPermissionNotFoundException extends DomainException {
  readonly reason = 'BOARD_PERMISSION_NOT_FOUND';
  readonly category = 'NOT_FOUND' as const;
  constructor() {
    super('This person has no explicit access to the board');
  }
}

/** Board permissions are granted to members (or guests) of the board's workspace. */
export class PermissionTargetNotMemberException extends DomainException {
  readonly reason = 'TARGET_NOT_WORKSPACE_MEMBER';
  readonly category = 'RULE_VIOLATION' as const;
  constructor() {
    super("Only people in the board's workspace can be given access");
  }
}
