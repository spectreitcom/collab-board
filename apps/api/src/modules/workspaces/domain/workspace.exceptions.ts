import { DomainException } from '../../../shared/domain';

export class InvalidWorkspaceNameException extends DomainException {
  readonly reason = 'INVALID_WORKSPACE_NAME';
  readonly category = 'RULE_VIOLATION' as const;
}

/** Also used for workspaces the caller is not a member of, so their existence is not revealed. */
export class WorkspaceNotFoundException extends DomainException {
  readonly reason = 'WORKSPACE_NOT_FOUND';
  readonly category = 'NOT_FOUND' as const;
  constructor() {
    super('Workspace not found');
  }
}

export class WorkspacePermissionDeniedException extends DomainException {
  readonly reason = 'WORKSPACE_PERMISSION_DENIED';
  readonly category = 'FORBIDDEN' as const;
  constructor(action: string) {
    super(`You are not allowed to ${action} in this workspace`);
  }
}

export class WorkspaceMemberNotFoundException extends DomainException {
  readonly reason = 'WORKSPACE_MEMBER_NOT_FOUND';
  readonly category = 'NOT_FOUND' as const;
  constructor() {
    super('Member not found');
  }
}

export class AlreadyWorkspaceMemberException extends DomainException {
  readonly reason = 'ALREADY_WORKSPACE_MEMBER';
  readonly category = 'CONFLICT' as const;
  constructor() {
    super('The user is already a member of this workspace');
  }
}

export class OwnerCannotLeaveException extends DomainException {
  readonly reason = 'OWNER_CANNOT_LEAVE';
  readonly category = 'RULE_VIOLATION' as const;
  constructor() {
    super('Transfer ownership before leaving the workspace');
  }
}

export class OwnerRoleImmutableException extends DomainException {
  readonly reason = 'OWNER_ROLE_IMMUTABLE';
  readonly category = 'RULE_VIOLATION' as const;
  constructor() {
    super("The owner's role can only change through an ownership transfer");
  }
}

export class WorkspaceConcurrencyException extends DomainException {
  readonly reason = 'WORKSPACE_MODIFIED';
  readonly category = 'VERSION_CONFLICT' as const;
  constructor() {
    super('The workspace was modified concurrently; please retry');
  }
}

export class InvitationNotFoundException extends DomainException {
  readonly reason = 'INVITATION_NOT_FOUND';
  readonly category = 'NOT_FOUND' as const;
  constructor() {
    super('Invitation not found or no longer valid');
  }
}

export class InvitationExpiredException extends DomainException {
  readonly reason = 'INVITATION_EXPIRED';
  readonly category = 'RULE_VIOLATION' as const;
  constructor() {
    super('This invitation has expired');
  }
}

export class InvitationEmailMismatchException extends DomainException {
  readonly reason = 'INVITATION_EMAIL_MISMATCH';
  readonly category = 'FORBIDDEN' as const;
  constructor() {
    super('This invitation was sent to a different email address');
  }
}
