import type {
  BoardKind,
  BoardPermissions,
  BoardRole,
  BoardStatus,
  BoardVisibility,
  GrantableBoardRole,
} from '../domain';

export interface BoardView {
  id: string;
  workspaceId: string;
  workspaceName: string;
  ownerId: string;
  name: string;
  description: string;
  thumbnailUrl: string | null;
  visibility: BoardVisibility;
  kind: BoardKind;
  status: BoardStatus;
  version: number;
  role: BoardRole;
  permissions: Omit<BoardPermissions, 'canView'>;
  isFavorite: boolean;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

/** Board row as stored, for read models (no access decision yet). */
export interface BoardRecord {
  id: string;
  workspaceId: string;
  ownerId: string;
  name: string;
  description: string;
  thumbnailUrl: string | null;
  visibility: BoardVisibility;
  kind: BoardKind;
  status: BoardStatus;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
  isFavorite: boolean;
  /** The caller's explicit permission on the board, if any. */
  explicitRole: GrantableBoardRole | null;
}

export interface BoardSearch {
  /** Workspaces to search, with the caller's role in each. */
  workspaces: Array<{ workspaceId: string; role: 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST' }>;
  userId: string;
  status: 'ACTIVE' | 'ARCHIVED';
  query?: string;
  favoritesOnly?: boolean;
  limit: number;
}

/** Query side of the Boards module (its own tables only). */
export const BOARD_READ_MODEL = Symbol('BoardReadModel');
export interface BoardReadModel {
  findOne(boardId: string, userId: string): Promise<BoardRecord | null>;
  /** Candidate boards the caller might see; the access policy makes the final decision. */
  search(criteria: BoardSearch): Promise<BoardRecord[]>;
}
