import { UserSessionRevoked } from '../events/identity.events';
import { SessionId, UserId } from '../value-objects';
import { Session } from './session';

const t0 = new Date('2026-12-01T10:00:00Z');
const at = (ms: number) => new Date(t0.getTime() + ms);
const DAY = 24 * 60 * 60 * 1000;
const GRACE = 15_000;

function startSession(): Session {
  return Session.start({
    id: SessionId.generate(),
    userId: UserId.generate(),
    refreshTokenHash: 'h1',
    userAgent: 'jest',
    ipAddress: '127.0.0.1',
    now: t0,
    ttlMs: 30 * DAY,
  });
}

describe('Session', () => {
  it('is active until it expires', () => {
    const session = startSession();
    expect(session.isActive(at(29 * DAY))).toBe(true);
    expect(session.isActive(at(30 * DAY))).toBe(false);
  });

  it('rotates the current refresh token', () => {
    const session = startSession();
    expect(
      session.rotate({ presentedHash: 'h1', nextHash: 'h2', now: at(1000), graceMs: GRACE }),
    ).toBe('rotated');
    const snapshot = session.toSnapshot();
    expect(snapshot.refreshTokenHash).toBe('h2');
    expect(snapshot.previousRefreshTokenHash).toBe('h1');
    expect(snapshot.lastUsedAt).toEqual(at(1000));
  });

  it('treats the previous token within the grace window as a concurrent refresh', () => {
    const session = startSession();
    session.rotate({ presentedHash: 'h1', nextHash: 'h2', now: at(1000), graceMs: GRACE });

    expect(
      session.rotate({ presentedHash: 'h1', nextHash: 'h3', now: at(5000), graceMs: GRACE }),
    ).toBe('concurrent');
    expect(session.isActive(at(5000))).toBe(true);
    expect(session.toSnapshot().refreshTokenHash).toBe('h2');
  });

  it('revokes the session when an old token is reused after the grace window', () => {
    const session = startSession();
    session.rotate({ presentedHash: 'h1', nextHash: 'h2', now: at(1000), graceMs: GRACE });

    const outcome = session.rotate({
      presentedHash: 'h1',
      nextHash: 'h3',
      now: at(1000 + GRACE + 1),
      graceMs: GRACE,
    });

    expect(outcome).toBe('reuse-detected');
    expect(session.isActive(at(1000 + GRACE + 1))).toBe(false);
    const [event] = session.pullDomainEvents();
    expect(event).toBeInstanceOf(UserSessionRevoked);
    expect((event as UserSessionRevoked).reason).toBe('REFRESH_TOKEN_REUSE');
  });

  it('revokes the session for an unknown token', () => {
    const session = startSession();
    expect(
      session.rotate({ presentedHash: 'forged', nextHash: 'h2', now: at(1), graceMs: GRACE }),
    ).toBe('reuse-detected');
    expect(session.toSnapshot().revokedReason).toBe('REFRESH_TOKEN_REUSE');
  });

  it('revokes only once', () => {
    const session = startSession();
    session.revoke('LOGOUT', at(1));
    session.revoke('REVOKED_BY_USER', at(2));
    expect(session.toSnapshot().revokedReason).toBe('LOGOUT');
    expect(session.pullDomainEvents()).toHaveLength(1);
  });
});
