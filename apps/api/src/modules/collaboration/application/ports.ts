import type { PresenceRecord } from '../domain';

/** A connection that joined a board room. */
export interface BoardConnection {
  connectionId: string;
  userId: string;
  boardId: string;
  workspaceId: string;
}

export interface ConnectionFilter {
  boardId?: string;
  workspaceId?: string;
}

/** Board rooms (`board:{boardId}`) of the real-time transport. Implemented with Socket.IO. */
export const REALTIME_ROOMS = Symbol('RealtimeRooms');
export interface RealtimeRooms {
  emitToBoard(boardId: string, event: string, payload: unknown, exceptConnectionId?: string): void;
  emitToConnection(connectionId: string, event: string, payload: unknown): void;
  connections(filter: ConnectionFilter): Promise<BoardConnection[]>;
  leaveBoard(connectionId: string, boardId: string): Promise<void>;
}

/** Transient presence with expiry (spec 11, 27: Redis, `presence:board:{boardId}:{connectionId}`). */
export const PRESENCE_STORE = Symbol('PresenceStore');
export interface PresenceStore {
  put(boardId: string, record: PresenceRecord, ttlSeconds: number): Promise<void>;
  /** Extends the expiry; false when the entry is gone. */
  touch(boardId: string, connectionId: string, ttlSeconds: number): Promise<boolean>;
  remove(boardId: string, connectionId: string): Promise<void>;
  list(boardId: string): Promise<PresenceRecord[]>;
  /** Removes all entries (single instance: on startup no connection exists yet). */
  clear(): Promise<void>;
}
