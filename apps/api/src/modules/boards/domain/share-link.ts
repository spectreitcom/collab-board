import { AggregateRoot, type UserId } from '../../../shared/domain';
import type { GrantableBoardRole } from './board-access.policy';
import { assertGrantableRole } from './board-invitation';
import { InvalidShareLinkExpiryException, ShareLinkNotFoundException } from './board.exceptions';
import type { BoardId } from './board-ids';
import type { ShareLinkId } from './sharing-ids';
import { ShareLinkCreated, ShareLinkRevoked } from './sharing.events';

export const SHARE_LINK_MAX_TTL_DAYS = 365;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface ShareLinkProps {
  id: ShareLinkId;
  boardId: BoardId;
  role: GrantableBoardRole;
  /** SHA-256 of the secret token; the token itself is only shown once to the creator. */
  tokenHash: string;
  createdBy: UserId;
  createdAt: Date;
  /** Null: never expires. */
  expiresAt: Date | null;
  revokedAt: Date | null;
}

/**
 * Shareable link (spec 12 ShareLink): authenticated users who open an active link get its role on the board. Links
 * never grant ownership, may expire and can be revoked.
 */
export class ShareLink extends AggregateRoot<ShareLinkId> {
  private constructor(private props: ShareLinkProps) {
    super(props.id);
  }

  static create(input: {
    id: ShareLinkId;
    boardId: BoardId;
    role: string;
    tokenHash: string;
    createdBy: UserId;
    /** Whole days, 1–365; null for a link without expiry. */
    expiresInDays: number | null;
    now: Date;
  }): ShareLink {
    const { expiresInDays, now } = input;
    if (
      expiresInDays !== null &&
      (!Number.isInteger(expiresInDays) ||
        expiresInDays < 1 ||
        expiresInDays > SHARE_LINK_MAX_TTL_DAYS)
    )
      throw new InvalidShareLinkExpiryException();
    const link = new ShareLink({
      id: input.id,
      boardId: input.boardId,
      role: assertGrantableRole(input.role),
      tokenHash: input.tokenHash,
      createdBy: input.createdBy,
      createdAt: now,
      expiresAt: expiresInDays === null ? null : new Date(now.getTime() + expiresInDays * DAY_MS),
      revokedAt: null,
    });
    link.raise(new ShareLinkCreated(input.id, input.boardId, input.createdBy, now, link.role));
    return link;
  }

  static restore(props: ShareLinkProps): ShareLink {
    return new ShareLink({ ...props });
  }

  get boardId(): BoardId {
    return this.props.boardId;
  }
  get role(): GrantableBoardRole {
    return this.props.role;
  }
  get createdBy(): UserId {
    return this.props.createdBy;
  }

  toSnapshot(): Readonly<ShareLinkProps> {
    return { ...this.props };
  }

  isActive(now: Date): boolean {
    return (
      this.props.revokedAt === null &&
      (this.props.expiresAt === null || this.props.expiresAt.getTime() > now.getTime())
    );
  }

  /** Inactive links are reported as missing: expired and revoked tokens reveal nothing. */
  assertActive(now: Date): void {
    if (!this.isActive(now)) throw new ShareLinkNotFoundException();
  }

  revoke(actorId: UserId, now: Date): void {
    if (this.props.revokedAt !== null) return;
    this.props = { ...this.props, revokedAt: now };
    this.raise(new ShareLinkRevoked(this.id, this.boardId, actorId, now));
  }
}
