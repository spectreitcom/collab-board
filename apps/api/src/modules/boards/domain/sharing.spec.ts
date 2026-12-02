import { Email, UserId } from '../../../shared/domain';
import {
  BOARD_INVITATION_TTL_MS,
  BoardId,
  BoardInvitation,
  BoardInvitationAccepted,
  BoardInvitationCreated,
  BoardInvitationEmailMismatchException,
  BoardInvitationExpiredException,
  BoardInvitationId,
  BoardInvitationNotFoundException,
  InvalidBoardRoleException,
  InvalidShareLinkExpiryException,
  ShareLink,
  ShareLinkCreated,
  ShareLinkId,
  ShareLinkNotFoundException,
  ShareLinkRevoked,
} from './index';

const now = new Date('2026-12-02T10:00:00Z');
const inviter = UserId.generate();
const invitee = UserId.generate();
const boardId = BoardId.generate();

function invitation(role = 'EDITOR') {
  return BoardInvitation.create({
    id: BoardInvitationId.generate(),
    boardId,
    email: Email.create('Ann@Example.com'),
    role,
    tokenHash: 'h'.repeat(64),
    invitedBy: inviter,
    now,
  });
}

describe('BoardInvitation', () => {
  it('is created pending for 7 days with an event that carries no token', () => {
    const inv = invitation();
    expect(inv.isPending(now)).toBe(true);
    expect(inv.isPending(new Date(now.getTime() + BOARD_INVITATION_TTL_MS))).toBe(false);
    const [event] = inv.pullDomainEvents();
    expect(event).toBeInstanceOf(BoardInvitationCreated);
    expect(JSON.stringify(event)).not.toContain('hhhh');
    expect((event as BoardInvitationCreated).email).toBe('ann@example.com');
  });

  it('rejects ownership and unknown roles', () => {
    expect(() => invitation('OWNER')).toThrow(InvalidBoardRoleException);
    expect(() => invitation('ADMIN')).toThrow(InvalidBoardRoleException);
  });

  it('is accepted only by the addressee, once, before expiry', () => {
    const inv = invitation();
    expect(() => inv.accept(invitee, Email.create('bob@example.com'), now)).toThrow(
      BoardInvitationEmailMismatchException,
    );
    expect(() =>
      inv.accept(
        invitee,
        Email.create('ann@example.com'),
        new Date(now.getTime() + BOARD_INVITATION_TTL_MS),
      ),
    ).toThrow(BoardInvitationExpiredException);
    inv.pullDomainEvents();
    inv.accept(invitee, Email.create('ANN@example.com'), now);
    expect(inv.pullDomainEvents()[0]).toBeInstanceOf(BoardInvitationAccepted);
    expect(() => inv.accept(invitee, Email.create('ann@example.com'), now)).toThrow(
      BoardInvitationNotFoundException,
    );
  });

  it('cannot be accepted after revocation; revoking an accepted invitation is a no-op', () => {
    const revoked = invitation();
    revoked.revoke(now);
    expect(() => revoked.accept(invitee, Email.create('ann@example.com'), now)).toThrow(
      BoardInvitationNotFoundException,
    );
    const accepted = invitation();
    accepted.accept(invitee, Email.create('ann@example.com'), now);
    accepted.revoke(now);
    expect(accepted.toSnapshot().revokedAt).toBeNull();
  });
});

function link(expiresInDays: number | null = null, role = 'VIEWER') {
  return ShareLink.create({
    id: ShareLinkId.generate(),
    boardId,
    role,
    tokenHash: 't'.repeat(64),
    createdBy: inviter,
    expiresInDays,
    now,
  });
}

describe('ShareLink', () => {
  it('is active until it expires', () => {
    const l = link(7);
    expect(l.pullDomainEvents()[0]).toBeInstanceOf(ShareLinkCreated);
    expect(l.isActive(new Date(now.getTime() + 6 * 86_400_000))).toBe(true);
    expect(() => l.assertActive(new Date(now.getTime() + 7 * 86_400_000))).toThrow(
      ShareLinkNotFoundException,
    );
    expect(link(null).isActive(new Date('2099-01-01'))).toBe(true);
  });

  it('validates expiry and role (never ownership)', () => {
    expect(() => link(0)).toThrow(InvalidShareLinkExpiryException);
    expect(() => link(366)).toThrow(InvalidShareLinkExpiryException);
    expect(() => link(1.5)).toThrow(InvalidShareLinkExpiryException);
    expect(() => link(null, 'OWNER')).toThrow(InvalidBoardRoleException);
  });

  it('revokes once', () => {
    const l = link();
    l.pullDomainEvents();
    l.revoke(inviter, now);
    l.revoke(inviter, now);
    expect(l.pullDomainEvents()).toEqual([expect.any(ShareLinkRevoked)]);
    expect(l.isActive(now)).toBe(false);
  });
});
