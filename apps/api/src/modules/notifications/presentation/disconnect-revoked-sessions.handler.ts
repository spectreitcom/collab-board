import { Logger } from '@nestjs/common';
import { EventsHandler, type IEventHandler } from '@nestjs/cqrs';

import { UserSessionRevoked } from '../../identity/domain';
import { SocketIoUserChannel } from '../infrastructure/socket-io.user-channel';

/**
 * A `/notifications` socket never sends messages, so it is never re-checked; close it as soon as its session ends
 * (logout, revoke, password change, refresh-token reuse — one event per revoked session).
 */
@EventsHandler(UserSessionRevoked)
export class DisconnectRevokedSessions implements IEventHandler<UserSessionRevoked> {
  private readonly logger = new Logger(DisconnectRevokedSessions.name);

  constructor(private readonly channel: SocketIoUserChannel) {}

  async handle(event: UserSessionRevoked): Promise<void> {
    await this.channel.disconnectSession(event.userId, event.sessionId).catch((error: unknown) => {
      this.logger.warn({ err: error, sessionId: event.sessionId }, 'Could not disconnect sockets');
    });
  }
}
