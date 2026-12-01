import { AggregateRoot, type Email, type UserId } from '../../../shared/domain';
import { WorkspaceMemberInvited } from './workspace.events';
import {
  InvitationEmailMismatchException,
  InvitationExpiredException,
  InvitationNotFoundException,
} from './workspace.exceptions';
import type { InvitationId, WorkspaceId } from './workspace-ids';
import type { AssignableWorkspaceRole } from './workspace-role';

export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface WorkspaceInvitationProps {
  id: InvitationId;
  workspaceId: WorkspaceId;
  email: Email;
  role: AssignableWorkspaceRole;
  /** SHA-256 of the secret token; the token itself is only shown once to the inviter. */
  tokenHash: string;
  invitedBy: UserId;
  createdAt: Date;
  expiresAt: Date;
  acceptedAt: Date | null;
  acceptedBy: UserId | null;
  revokedAt: Date | null;
}

export class WorkspaceInvitation extends AggregateRoot<InvitationId> {
  private constructor(private props: WorkspaceInvitationProps) {
    super(props.id);
  }

  static create(input: {
    id: InvitationId;
    workspaceId: WorkspaceId;
    email: Email;
    role: AssignableWorkspaceRole;
    tokenHash: string;
    invitedBy: UserId;
    now: Date;
  }): WorkspaceInvitation {
    const { now, ...fields } = input;
    const invitation = new WorkspaceInvitation({
      ...fields,
      createdAt: now,
      expiresAt: new Date(now.getTime() + INVITATION_TTL_MS),
      acceptedAt: null,
      acceptedBy: null,
      revokedAt: null,
    });
    invitation.raise(
      new WorkspaceMemberInvited(
        input.id,
        input.workspaceId,
        input.email.value,
        input.role,
        input.invitedBy,
        input.now,
      ),
    );
    return invitation;
  }

  static restore(props: WorkspaceInvitationProps): WorkspaceInvitation {
    return new WorkspaceInvitation({ ...props });
  }

  get workspaceId(): WorkspaceId {
    return this.props.workspaceId;
  }

  get role(): AssignableWorkspaceRole {
    return this.props.role;
  }

  get invitedBy(): UserId {
    return this.props.invitedBy;
  }

  toSnapshot(): Readonly<WorkspaceInvitationProps> {
    return { ...this.props };
  }

  isPending(now: Date): boolean {
    return (
      this.props.acceptedAt === null &&
      this.props.revokedAt === null &&
      this.props.expiresAt.getTime() > now.getTime()
    );
  }

  /** Only the addressee can accept, so a forwarded link is useless to anyone else. */
  accept(userId: UserId, userEmail: Email, now: Date): void {
    if (this.props.acceptedAt !== null || this.props.revokedAt !== null)
      throw new InvitationNotFoundException();
    if (this.props.expiresAt.getTime() <= now.getTime()) throw new InvitationExpiredException();
    if (!userEmail.equals(this.props.email)) throw new InvitationEmailMismatchException();
    this.props = { ...this.props, acceptedAt: now, acceptedBy: userId };
  }

  revoke(now: Date): void {
    if (this.props.revokedAt !== null || this.props.acceptedAt !== null) return;
    this.props = { ...this.props, revokedAt: now };
  }
}
