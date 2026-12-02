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

/** Share links are redeemable only on boards with SHARED_LINK visibility. */
export class LinkSharingDisabledException extends DomainException {
  readonly reason = 'LINK_SHARING_DISABLED';
  readonly category = 'RULE_VIOLATION' as const;
  constructor() {
    super('Link sharing is turned off for this board');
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

/** Also used for accepted and revoked invitations, so a used token reveals nothing. */
export class BoardInvitationNotFoundException extends DomainException {
  readonly reason = 'BOARD_INVITATION_NOT_FOUND';
  readonly category = 'NOT_FOUND' as const;
  constructor() {
    super('Invitation not found');
  }
}

export class BoardInvitationExpiredException extends DomainException {
  readonly reason = 'BOARD_INVITATION_EXPIRED';
  readonly category = 'RULE_VIOLATION' as const;
  constructor() {
    super('This invitation has expired; ask for a new one');
  }
}

export class BoardInvitationEmailMismatchException extends DomainException {
  readonly reason = 'BOARD_INVITATION_EMAIL_MISMATCH';
  readonly category = 'FORBIDDEN' as const;
  constructor() {
    super('This invitation was sent to a different e-mail address');
  }
}

/** Unknown, expired and revoked links look the same. */
export class ShareLinkNotFoundException extends DomainException {
  readonly reason = 'SHARE_LINK_NOT_FOUND';
  readonly category = 'NOT_FOUND' as const;
  constructor() {
    super('This link is invalid or has expired');
  }
}

export class InvalidShareLinkExpiryException extends DomainException {
  readonly reason = 'INVALID_SHARE_LINK_EXPIRY';
  readonly category = 'RULE_VIOLATION' as const;
  constructor() {
    super('A share link can expire after 1 to 365 days');
  }
}
