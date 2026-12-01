import type { DomainEvent } from '../../../../shared/domain';
import type { SessionId, UserId } from '../value-objects';

export class UserRegistered implements DomainEvent {
  readonly eventName = 'identity.user-registered';
  constructor(
    readonly userId: UserId,
    readonly occurredAt: Date,
  ) {}
}

export class UserProfileUpdated implements DomainEvent {
  readonly eventName = 'identity.user-profile-updated';
  constructor(
    readonly userId: UserId,
    readonly occurredAt: Date,
  ) {}
}

export class UserPasswordChanged implements DomainEvent {
  readonly eventName = 'identity.user-password-changed';
  constructor(
    readonly userId: UserId,
    readonly occurredAt: Date,
  ) {}
}

export type SessionRevocationReason =
  'LOGOUT' | 'REVOKED_BY_USER' | 'PASSWORD_CHANGED' | 'REFRESH_TOKEN_REUSE';

export class UserSessionRevoked implements DomainEvent {
  readonly eventName = 'identity.user-session-revoked';
  constructor(
    readonly userId: UserId,
    readonly sessionId: SessionId,
    readonly reason: SessionRevocationReason,
    readonly occurredAt: Date,
  ) {}
}
