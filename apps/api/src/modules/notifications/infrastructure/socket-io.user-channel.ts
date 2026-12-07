import { Injectable } from '@nestjs/common';
import type { Namespace } from 'socket.io';

import type { UserChannel } from '../../../shared/application';
import type { SocketIdentity } from '../../../shared/presentation/realtime/socket-auth';

export const userRoom = (userId: string) => `user:${userId}`;

/** Socket.IO implementation of UserChannel: emits to a user's connections on the `/notifications` namespace. */
@Injectable()
export class SocketIoUserChannel implements UserChannel {
  private namespace: Namespace | null = null;

  attach(namespace: Namespace): void {
    this.namespace = namespace;
  }

  emitToUser(userId: string, event: string, payload: unknown): void {
    this.namespace?.to(userRoom(userId)).emit(event, payload);
  }

  /** Closes the user's connections that belong to the given (revoked) session. */
  async disconnectSession(userId: string, sessionId: string): Promise<void> {
    if (!this.namespace) return;
    const sockets = await this.namespace.in(userRoom(userId)).fetchSockets();
    for (const socket of sockets) {
      if ((socket.data as Partial<SocketIdentity>).sessionId === sessionId) socket.disconnect(true);
    }
  }
}
