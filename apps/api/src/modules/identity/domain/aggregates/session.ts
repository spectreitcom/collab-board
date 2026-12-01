import { AggregateRoot } from '../../../../shared/domain';
import { type SessionRevocationReason, UserSessionRevoked } from '../events/identity.events';
import type { SessionId, UserId } from '../value-objects';

export interface SessionProps {
  id: SessionId;
  userId: UserId;
  /** SHA-256 of the current refresh token secret — the secret itself is never stored. */
  refreshTokenHash: string;
  /** Hash of the token replaced by the last rotation, kept to tell races from token theft. */
  previousRefreshTokenHash: string | null;
  rotatedAt: Date | null;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: Date;
  lastUsedAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  revokedReason: SessionRevocationReason | null;
}

/**
 * Outcome of presenting a refresh token:
 * - `rotated`: valid current token, replaced by a new one;
 * - `concurrent`: the previous token, presented within the grace window (parallel requests) — reject, keep session;
 * - `reuse-detected`: an older or foreign token — possible theft, the session has been revoked.
 */
export type RotationOutcome = 'rotated' | 'concurrent' | 'reuse-detected';

export class Session extends AggregateRoot<SessionId> {
  private constructor(private props: SessionProps) {
    super(props.id);
  }

  static start(input: {
    id: SessionId;
    userId: UserId;
    refreshTokenHash: string;
    userAgent: string | null;
    ipAddress: string | null;
    now: Date;
    ttlMs: number;
  }): Session {
    return new Session({
      id: input.id,
      userId: input.userId,
      refreshTokenHash: input.refreshTokenHash,
      previousRefreshTokenHash: null,
      rotatedAt: null,
      userAgent: input.userAgent,
      ipAddress: input.ipAddress,
      createdAt: input.now,
      lastUsedAt: input.now,
      expiresAt: new Date(input.now.getTime() + input.ttlMs),
      revokedAt: null,
      revokedReason: null,
    });
  }

  static restore(props: SessionProps): Session {
    return new Session({ ...props });
  }

  get userId(): UserId {
    return this.props.userId;
  }

  /** Snapshot for persistence mappers and read models. */
  toSnapshot(): Readonly<SessionProps> {
    return { ...this.props };
  }

  isActive(now: Date): boolean {
    return this.props.revokedAt === null && this.props.expiresAt.getTime() > now.getTime();
  }

  rotate(input: {
    presentedHash: string;
    nextHash: string;
    now: Date;
    graceMs: number;
  }): RotationOutcome {
    const { presentedHash, nextHash, now, graceMs } = input;

    if (presentedHash === this.props.refreshTokenHash) {
      this.props = {
        ...this.props,
        previousRefreshTokenHash: this.props.refreshTokenHash,
        refreshTokenHash: nextHash,
        rotatedAt: now,
        lastUsedAt: now,
      };
      return 'rotated';
    }

    const rotatedAt = this.props.rotatedAt;
    if (
      presentedHash === this.props.previousRefreshTokenHash &&
      rotatedAt !== null &&
      now.getTime() - rotatedAt.getTime() <= graceMs
    ) {
      return 'concurrent';
    }

    this.revoke('REFRESH_TOKEN_REUSE', now);
    return 'reuse-detected';
  }

  revoke(reason: SessionRevocationReason, now: Date): void {
    if (this.props.revokedAt !== null) return;
    this.props = { ...this.props, revokedAt: now, revokedReason: reason };
    this.raise(new UserSessionRevoked(this.props.userId, this.id, reason, now));
  }
}
