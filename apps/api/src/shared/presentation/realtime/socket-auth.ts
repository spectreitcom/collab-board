import type { Logger } from '@nestjs/common';
import type { Socket } from 'socket.io';

import type { SessionAuthenticator, UserDirectory } from '../../application';
import { handshakeToken } from './handshake';

/** Identity every authenticated real-time connection carries in `socket.data`. */
export interface SocketIdentity {
  userId: string;
  sessionId: string;
  displayName: string;
}

/**
 * Socket.IO handshake authentication shared by all namespaces: the session cookie (same token and checks as REST).
 * Unauthenticated connections are rejected with `{ code: 'UNAUTHENTICATED' }`. Middleware is per namespace, so each
 * gateway registers it on its own namespace in `afterInit`.
 */
export function createSocketAuthMiddleware(
  sessions: SessionAuthenticator,
  users: UserDirectory,
  logger: Logger,
): (socket: Socket, next: (error?: Error) => void) => void {
  return (socket, next) => {
    void (async () => {
      const token = handshakeToken(socket.handshake);
      const session = token ? await sessions.authenticate(token) : null;
      if (!session) {
        const error = new Error('Authentication required') as Error & { data: unknown };
        error.data = { code: 'UNAUTHENTICATED' };
        next(error);
        return;
      }
      const [user] = await users.findByIds([session.userId]);
      const identity: SocketIdentity = {
        userId: session.userId,
        sessionId: session.sessionId,
        displayName: user?.displayName ?? 'Someone',
      };
      Object.assign((socket.data ??= {}) as object, identity);
      next();
    })().catch((error: unknown) => {
      logger.error({ err: error }, 'WebSocket handshake failed');
      next(new Error('Internal server error'));
    });
  };
}
