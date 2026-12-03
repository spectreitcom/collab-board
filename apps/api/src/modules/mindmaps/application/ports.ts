import type { CommittedMindMapOperation, MindMapSnapshot } from '@board/contracts';

export const MIND_MAP_READ_MODEL = Symbol('MindMapReadModel');

/** Read side of mind maps (CQRS): reads straight from the database into contract views. */
export interface MindMapReadModel {
  /**
   * Live topics, relationships, boundaries and summaries, the settings and the revision they represent, read
   * consistently. A board without a map row yet yields revision 0, default settings and a virtual root topic
   * (`id === boardId`).
   */
  snapshot(
    boardId: string,
  ): Promise<{ revision: bigint } & Omit<MindMapSnapshot, 'boardId' | 'revision'>>;
  /** Up to `limit` journal entries after `afterRevision`, in revision order, and the current revision. */
  changes(
    boardId: string,
    afterRevision: bigint,
    limit: number,
  ): Promise<{ revision: bigint; operations: CommittedMindMapOperation[] }>;
}

export const VIEW_STATE_STORE = Symbol('MindMapViewStateStore');

/** Per-user view state (collapsed topic ids) of a mind map. */
export interface MindMapViewStateStore {
  get(boardId: string, userId: string): Promise<string[]>;
  put(boardId: string, userId: string, collapsed: string[], now: Date): Promise<void>;
}
