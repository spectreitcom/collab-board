import type { CanvasElement, CommittedBoardOperation } from '@board/contracts';

export const CANVAS_READ_MODEL = Symbol('CanvasReadModel');

/** Read side of the canvas (CQRS): reads straight from the database into contract views. */
export interface CanvasReadModel {
  /** Live elements and the revision they represent, read consistently. */
  snapshot(boardId: string): Promise<{ revision: bigint; elements: CanvasElement[] }>;
  /** Current revision (0 before the first commit). */
  revision(boardId: string): Promise<bigint>;
  /** Up to `limit` journal entries after `afterRevision`, in revision order, and the current revision. */
  changes(
    boardId: string,
    afterRevision: bigint,
    limit: number,
  ): Promise<{ revision: bigint; operations: CommittedBoardOperation[] }>;
}
