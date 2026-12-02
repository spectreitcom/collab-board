import type { Email } from '../../../shared/domain';
import type { Board } from './board';
import type { BoardId } from './board-ids';
import type { BoardInvitation } from './board-invitation';
import type { ShareLink } from './share-link';
import type { BoardInvitationId, ShareLinkId } from './sharing-ids';

export const BOARD_REPOSITORY = Symbol('BoardRepository');
export interface BoardRepository {
  findById(id: BoardId): Promise<Board | null>;
  /** Inserts (with its canvas state) or updates; throws BoardVersionConflictException on a stale update. */
  save(board: Board): Promise<void>;
  /** Marks every board of a deleted workspace as deleted; returns how many changed. Idempotent. */
  deleteAllInWorkspace(workspaceId: string, now: Date): Promise<number>;
}

export const BOARD_FAVORITES = Symbol('BoardFavorites');
export interface BoardFavorites {
  add(userId: string, boardId: BoardId, now: Date): Promise<void>;
  remove(userId: string, boardId: BoardId): Promise<void>;
}

export const BOARD_INVITATION_REPOSITORY = Symbol('BoardInvitationRepository');
export interface BoardInvitationRepository {
  findById(id: BoardInvitationId): Promise<BoardInvitation | null>;
  findByTokenHash(tokenHash: string): Promise<BoardInvitation | null>;
  /** Pending invitations of the board, optionally only for one address; newest first. */
  findPending(boardId: BoardId, now: Date, email?: Email): Promise<BoardInvitation[]>;
  save(invitation: BoardInvitation): Promise<void>;
}

export const SHARE_LINK_REPOSITORY = Symbol('ShareLinkRepository');
export interface ShareLinkRepository {
  findById(id: ShareLinkId): Promise<ShareLink | null>;
  findByTokenHash(tokenHash: string): Promise<ShareLink | null>;
  /** Active links of the board, newest first. */
  findActive(boardId: BoardId, now: Date): Promise<ShareLink[]>;
  save(link: ShareLink): Promise<void>;
}
