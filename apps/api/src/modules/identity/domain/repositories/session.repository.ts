import type { Session } from '../aggregates/session';
import type { SessionId, UserId } from '../value-objects';

export const SESSION_REPOSITORY = Symbol('SessionRepository');

export interface SessionRepository {
  findById(id: SessionId): Promise<Session | null>;
  /** Not revoked and not expired at `now`, most recently used first. */
  findActiveByUserId(userId: UserId, now: Date): Promise<Session[]>;
  save(session: Session): Promise<void>;
}
