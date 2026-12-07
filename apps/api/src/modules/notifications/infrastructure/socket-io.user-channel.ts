import { Injectable } from '@nestjs/common';
import type { Namespace } from 'socket.io';

import type { UserChannel } from '../../../shared/application';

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
}
