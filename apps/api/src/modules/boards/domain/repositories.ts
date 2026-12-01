import type { Board } from './board';
import type { BoardId } from './board-ids';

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
