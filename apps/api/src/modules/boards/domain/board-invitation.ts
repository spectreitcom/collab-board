import { AggregateRoot, type Email, type UserId } from '../../../shared/domain';
import { GRANTABLE_BOARD_ROLES, type GrantableBoardRole } from './board-access.policy';
import {
  BoardInvitationEmailMismatchException,
  BoardInvitationExpiredException,
  BoardInvitationNotFoundException,
  InvalidBoardRoleException,
} from './board.exceptions';
import type { BoardId } from './board-ids';
import type { BoardInvitationId } from './sharing-ids';
import { BoardInvitationAccepted, BoardInvitationCreated } from './sharing.events';

export const BOARD_INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface BoardInvitationProps {
  id: BoardInvitationId;
  boardId: BoardId;
  email: Email;
  role: GrantableBoardRole;
  /** SHA-256 of the secret token; the token itself is only shown once to the inviter. */
  tokenHash: string;
  invitedBy: UserId;
  createdAt: Date;
  expiresAt: Date;
  acceptedAt: Date | null;
  acceptedBy: UserId | null;
  revokedAt: Date | null;
}

export function assertGrantableRole(role: string): GrantableBoardRole {
  if (!(GRANTABLE_BOARD_ROLES as readonly string[]).includes(role))
    throw new InvalidBoardRoleException();
  return role as GrantableBoardRole;
}

/**
 * Invitation of an e-mail address to a board with a role (spec 12 BoardInvitation). Expires after 7 days; only the
 * addressee can accept it, so a forwarded link is useless to anyone else.
 */
export class BoardInvitation extends AggregateRoot<BoardInvitationId> {
  private constructor(private props: BoardInvitationProps) {
    super(props.id);
  }

  static create(input: {
    id: BoardInvitationId;
    boardId: BoardId;
    email: Email;
    role: string;
    tokenHash: string;
    invitedBy: UserId;
    now: Date;
  }): BoardInvitation {
    const { now, role, ...fields } = input;
    const invitation = new BoardInvitation({
      ...fields,
      role: assertGrantableRole(role),
      createdAt: now,
      expiresAt: new Date(now.getTime() + BOARD_INVITATION_TTL_MS),
      acceptedAt: null,
      acceptedBy: null,
      revokedAt: null,
    });
    invitation.raise(
      new BoardInvitationCreated(
        input.id,
        input.boardId,
        input.invitedBy,
        now,
        input.email.value,
        invitation.role,
      ),
    );
    return invitation;
  }

  static restore(props: BoardInvitationProps): BoardInvitation {
    return new BoardInvitation({ ...props });
  }

  get boardId(): BoardId {
    return this.props.boardId;
  }
  get role(): GrantableBoardRole {
    return this.props.role;
  }
  get invitedBy(): UserId {
    return this.props.invitedBy;
  }
  get email(): Email {
    return this.props.email;
  }

  toSnapshot(): Readonly<BoardInvitationProps> {
    return { ...this.props };
  }

  isPending(now: Date): boolean {
    return (
      this.props.acceptedAt === null &&
      this.props.revokedAt === null &&
      this.props.expiresAt.getTime() > now.getTime()
    );
  }

  accept(userId: UserId, userEmail: Email, now: Date): void {
    if (this.props.acceptedAt !== null || this.props.revokedAt !== null)
      throw new BoardInvitationNotFoundException();
    if (this.props.expiresAt.getTime() <= now.getTime())
      throw new BoardInvitationExpiredException();
    if (!userEmail.equals(this.props.email)) throw new BoardInvitationEmailMismatchException();
    this.props = { ...this.props, acceptedAt: now, acceptedBy: userId };
    this.raise(new BoardInvitationAccepted(this.id, this.boardId, userId, now));
  }

  /** Idempotent; accepted invitations stay accepted. */
  revoke(now: Date): void {
    if (this.props.revokedAt !== null || this.props.acceptedAt !== null) return;
    this.props = { ...this.props, revokedAt: now };
  }
}
