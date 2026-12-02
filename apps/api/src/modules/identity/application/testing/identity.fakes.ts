/* Test doubles for identity use cases — in-memory, deterministic, no framework. */
import type { EventBus } from '@nestjs/cqrs';

import type { Clock, TransactionManager } from '../../../../shared/application';
import type { DomainEvent } from '../../../../shared/domain';
import {
  type Email,
  EmailAlreadyTakenException,
  type Password,
  PasswordHash,
  Session,
  type SessionId,
  type SessionRepository,
  User,
  type UserId,
  type UserRepository,
} from '../../domain';
import type {
  AccessTokenClaims,
  AccessTokenService,
  AuthSettings,
  IssuedToken,
  PasswordHasher,
  RefreshTokenCodec,
  SessionRevocationList,
} from '../ports';
import { SessionIssuer } from '../services/session-issuer';

export class InMemoryUserRepository implements UserRepository {
  readonly rows = new Map<string, User>();

  findById(id: UserId) {
    return Promise.resolve(this.rows.get(id) ?? null);
  }

  findByEmail(email: Email) {
    return Promise.resolve([...this.rows.values()].find((u) => u.email.equals(email)) ?? null);
  }

  save(user: User) {
    const clash = [...this.rows.values()].find(
      (u) => u.email.equals(user.email) && u.id !== user.id,
    );
    if (clash) return Promise.reject(new EmailAlreadyTakenException());
    this.rows.set(user.id, user);
    return Promise.resolve();
  }
}

export class InMemorySessionRepository implements SessionRepository {
  readonly rows = new Map<string, Session>();

  findById(id: SessionId) {
    const s = this.rows.get(id);
    // Return a fresh copy, like a real repository would.
    return Promise.resolve(s ? Session.restore({ ...s.toSnapshot() }) : null);
  }

  findActiveByUserId(userId: UserId, now: Date) {
    return Promise.resolve(
      [...this.rows.values()]
        .filter((s) => s.userId === userId && s.isActive(now))
        .map((s) => Session.restore({ ...s.toSnapshot() })),
    );
  }

  save(session: Session) {
    this.rows.set(session.id, Session.restore({ ...session.toSnapshot() }));
    return Promise.resolve();
  }
}

/** "Hashes" by prefixing; counts dummy verifications to prove timing protection is exercised. */
export class FakePasswordHasher implements PasswordHasher {
  dummyVerifications = 0;

  hash(password: Password) {
    return Promise.resolve(PasswordHash.fromHashed(`hashed:${password.value}`));
  }

  verify(hash: PasswordHash, plain: string) {
    return Promise.resolve(hash.value === `hashed:${plain}`);
  }

  verifyAgainstDummy() {
    this.dummyVerifications += 1;
    return Promise.resolve();
  }
}

export class FakeAccessTokenService implements AccessTokenService {
  constructor(private readonly ttlMs: number) {}

  issue(claims: AccessTokenClaims, now: Date): Promise<IssuedToken> {
    return Promise.resolve({
      token: `at:${claims.userId}:${claims.sessionId}`,
      expiresAt: new Date(now.getTime() + this.ttlMs),
    });
  }

  verify(token: string) {
    const [, userId, sessionId] = token.split(':');
    return Promise.resolve(
      userId && sessionId ? ({ userId, sessionId } as AccessTokenClaims) : null,
    );
  }
}

export class FakeRefreshTokenCodec implements RefreshTokenCodec {
  private counter = 0;

  generate(sessionId: SessionId) {
    this.counter += 1;
    const secret = `secret${this.counter}`;
    return { token: `${sessionId}.${secret}`, hash: `h(${secret})` };
  }

  parse(token: string) {
    const [sessionId, secret] = token.split('.');
    return sessionId && secret ? { sessionId: sessionId as SessionId, hash: `h(${secret})` } : null;
  }
}

export class InMemoryRevocationList implements SessionRevocationList {
  readonly ids = new Set<string>();
  add(id: SessionId) {
    this.ids.add(id);
    return Promise.resolve();
  }
  has(id: SessionId) {
    return Promise.resolve(this.ids.has(id));
  }
}

export class ManualClock implements Clock {
  constructor(private current: Date) {}
  now() {
    return this.current;
  }
  advance(ms: number) {
    this.current = new Date(this.current.getTime() + ms);
  }
}

export const passthroughTransactions: TransactionManager = {
  run: (work) => work(),
  afterCommit: (callback) => void callback(),
};

export class RecordingEventBus {
  readonly published: DomainEvent[] = [];
  publishAll(events: DomainEvent[]) {
    this.published.push(...events);
  }
  asEventBus(): EventBus {
    return this as unknown as EventBus;
  }
}

export const testAuthSettings: AuthSettings = {
  accessTokenTtlMs: 15 * 60_000,
  refreshTokenTtlMs: 30 * 24 * 60 * 60_000,
  refreshGraceMs: 15_000,
};

/** Wires every fake together, mirroring the Nest module. */
export function createIdentityTestContext() {
  const users = new InMemoryUserRepository();
  const sessions = new InMemorySessionRepository();
  const hasher = new FakePasswordHasher();
  const accessTokens = new FakeAccessTokenService(testAuthSettings.accessTokenTtlMs);
  const codec = new FakeRefreshTokenCodec();
  const revocations = new InMemoryRevocationList();
  const clock = new ManualClock(new Date('2026-12-01T10:00:00Z'));
  const events = new RecordingEventBus();
  const issuer = new SessionIssuer(sessions, accessTokens, codec, testAuthSettings);
  return { users, sessions, hasher, accessTokens, codec, revocations, clock, events, issuer };
}
