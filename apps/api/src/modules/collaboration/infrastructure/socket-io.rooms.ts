import { Injectable } from '@nestjs/common';
import type { Server, Socket } from 'socket.io';

import type { UserChannel } from '../../../shared/application';
import type { BoardConnection, ConnectionFilter, RealtimeRooms } from '../application';

/** Data kept on each socket (set by the handshake and `board:join`). */
export interface SocketData {
  userId: string;
  sessionId: string;
  displayName: string;
  /** Joined boards → their workspace. */
  boards: Map<string, string>;
}

export type BoardSocket = Socket<
  Record<string, (...args: unknown[]) => void>,
  Record<string, (...args: unknown[]) => void>,
  Record<string, never>,
  SocketData
>;

export const boardRoom = (boardId: string) => `board:${boardId}`;
export const userRoom = (userId: string) => `user:${userId}`;

/**
 * Socket.IO implementation of board rooms and user rooms (single instance; a Redis adapter would make it
 * multi-instance). Also the UserChannel port for other modules (notifications).
 */
@Injectable()
export class SocketIoRooms implements RealtimeRooms, UserChannel {
  private server: Server | null = null;

  attach(server: Server): void {
    this.server = server;
  }

  emitToBoard(boardId: string, event: string, payload: unknown, exceptConnectionId?: string): void {
    if (!this.server) return;
    const room = this.server.to(boardRoom(boardId));
    (exceptConnectionId ? room.except(exceptConnectionId) : room).emit(event, payload);
  }

  emitToUser(userId: string, event: string, payload: unknown): void {
    this.server?.to(userRoom(userId)).emit(event, payload);
  }

  emitToConnection(connectionId: string, event: string, payload: unknown): void {
    this.server?.to(connectionId).emit(event, payload);
  }

  async connections(filter: ConnectionFilter): Promise<BoardConnection[]> {
    if (!this.server) return [];
    const sockets = filter.boardId
      ? await this.server.in(boardRoom(filter.boardId)).fetchSockets()
      : await this.server.fetchSockets();
    const result: BoardConnection[] = [];
    for (const socket of sockets) {
      const data = socket.data as Partial<SocketData>;
      if (!data.userId || !data.boards) continue;
      for (const [boardId, workspaceId] of data.boards) {
        if (filter.boardId && boardId !== filter.boardId) continue;
        if (filter.workspaceId && workspaceId !== filter.workspaceId) continue;
        result.push({ connectionId: socket.id, userId: data.userId, boardId, workspaceId });
      }
    }
    return result;
  }

  async leaveBoard(connectionId: string, boardId: string): Promise<void> {
    if (!this.server) return;
    const [socket] = await this.server.in(connectionId).fetchSockets();
    if (!socket) return;
    socket.leave(boardRoom(boardId));
    (socket.data as Partial<SocketData>).boards?.delete(boardId);
  }
}
