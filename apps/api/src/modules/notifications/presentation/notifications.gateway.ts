import { NOTIFICATIONS_NAMESPACE } from '@board/contracts';
import { Inject, Logger } from '@nestjs/common';
import { type OnGatewayConnection, type OnGatewayInit, WebSocketGateway } from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';

import {
  SESSION_AUTHENTICATOR,
  type SessionAuthenticator,
  USER_DIRECTORY,
  type UserDirectory,
} from '../../../shared/application';
import {
  createSocketAuthMiddleware,
  type SocketIdentity,
} from '../../../shared/presentation/realtime/socket-auth';
import { SocketIoUserChannel, userRoom } from '../infrastructure/socket-io.user-channel';

/**
 * `/notifications` namespace (spec 17): authenticates the handshake like the board namespace and puts each connection
 * in its `user:{id}` room. Server → client only; it handles no client messages.
 */
@WebSocketGateway({ namespace: NOTIFICATIONS_NAMESPACE })
export class NotificationsGateway implements OnGatewayInit, OnGatewayConnection {
  private readonly logger = new Logger(NotificationsGateway.name);

  constructor(
    private readonly channel: SocketIoUserChannel,
    @Inject(SESSION_AUTHENTICATOR) private readonly sessions: SessionAuthenticator,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  afterInit(namespace: Namespace): void {
    this.channel.attach(namespace);
    namespace.use(createSocketAuthMiddleware(this.sessions, this.users, this.logger));
  }

  async handleConnection(socket: Socket<never, never, never, SocketIdentity>): Promise<void> {
    await socket.join(userRoom(socket.data.userId));
  }
}
