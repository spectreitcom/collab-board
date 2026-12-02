import { Module } from '@nestjs/common';

import { USER_CHANNEL } from '../../shared/application';
import { BoardsModule } from '../boards/boards.module';
import { IdentityModule } from '../identity/identity.module';
import {
  BroadcastCommittedOperations,
  CollaborationService,
  PRESENCE_STORE,
  REALTIME_ROOMS,
  RevalidateAccessOnPermissionChanges,
} from './application';
import { RedisPresenceStore } from './infrastructure/redis-presence.store';
import { SocketIoRooms } from './infrastructure/socket-io.rooms';
import { BoardGateway } from './presentation/board.gateway';

/**
 * Collaboration bounded context (spec section 11): Socket.IO board rooms, broadcasting committed canvas operations,
 * presence, cursors and selections; publishes UserChannel (pushes to a user's connections). Canvas changes go through
 * the Canvas module's commands (CQRS buses); board access through BoardDirectory; authentication through
 * SessionAuthenticator.
 */
@Module({
  imports: [BoardsModule, IdentityModule],
  providers: [
    SocketIoRooms,
    { provide: REALTIME_ROOMS, useExisting: SocketIoRooms },
    { provide: USER_CHANNEL, useExisting: SocketIoRooms },
    { provide: PRESENCE_STORE, useClass: RedisPresenceStore },
    CollaborationService,
    BroadcastCommittedOperations,
    RevalidateAccessOnPermissionChanges,
    BoardGateway,
  ],
  exports: [USER_CHANNEL],
})
export class CollaborationModule {}
