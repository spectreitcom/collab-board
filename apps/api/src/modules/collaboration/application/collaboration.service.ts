import {
  type AccessChanged,
  type AccessRevoked,
  type Presence,
  type PresenceJoined,
  type PresenceLeft,
  PRESENCE_TTL_SECONDS,
  type SelectionUpdated,
  ServerEvent,
} from '@board/contracts';
import { Inject, Injectable } from '@nestjs/common';

import {
  BOARD_DIRECTORY,
  type BoardAccessSummary,
  type BoardDirectory,
  CLOCK,
  type Clock,
  SESSION_AUTHENTICATOR,
  type SessionAuthenticator,
} from '../../../shared/application';
import {
  BoardRoomNotFoundException,
  BoardRoomWrongKindException,
  ConnectionSessionEndedException,
  type PresenceRecord,
  presenceColor,
} from '../domain';
import {
  type ConnectionFilter,
  PRESENCE_STORE,
  type PresenceStore,
  REALTIME_ROOMS,
  type RealtimeRooms,
} from './ports';

/** The authenticated user behind a connection (from the handshake). */
export interface ConnectionIdentity {
  connectionId: string;
  userId: string;
  sessionId: string;
  displayName: string;
}

/**
 * Collaboration use cases (spec 11): board room authorization, presence and selections, and re-checking access of
 * open connections when permissions change. Transient state only — canvas changes go through the Canvas commands.
 */
@Injectable()
export class CollaborationService {
  constructor(
    @Inject(BOARD_DIRECTORY) private readonly boards: BoardDirectory,
    @Inject(SESSION_AUTHENTICATOR) private readonly sessions: SessionAuthenticator,
    @Inject(PRESENCE_STORE) private readonly presence: PresenceStore,
    @Inject(REALTIME_ROOMS) private readonly rooms: RealtimeRooms,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Long-lived connections outlive access tokens: every request re-checks the session. */
  async requireActiveSession(identity: ConnectionIdentity): Promise<void> {
    if (!(await this.sessions.isActive(identity.sessionId)))
      throw new ConnectionSessionEndedException();
  }

  /** `board:join` authorization (spec 11: each user must be authorized before joining a board room). */
  async authorizeJoin(boardId: string, identity: ConnectionIdentity): Promise<BoardAccessSummary> {
    await this.requireActiveSession(identity);
    const access = await this.boards.access(boardId, identity.userId);
    if (!access?.canView) throw new BoardRoomNotFoundException();
    if (access.kind !== 'WHITEBOARD') throw new BoardRoomWrongKindException();
    return access;
  }

  /** Registers the connection's presence and announces it; returns everyone present (including it). */
  async enter(boardId: string, identity: ConnectionIdentity): Promise<Presence[]> {
    const record: PresenceRecord = {
      connectionId: identity.connectionId,
      userId: identity.userId,
      displayName: identity.displayName,
      color: presenceColor(identity.userId),
      selection: [],
      lastActiveAt: this.clock.now().toISOString(),
    };
    await this.presence.put(boardId, record, PRESENCE_TTL_SECONDS);
    this.rooms.emitToBoard(
      boardId,
      ServerEvent.presenceJoined,
      { boardId, presence: record } satisfies PresenceJoined,
      identity.connectionId,
    );
    return this.presence.list(boardId);
  }

  async leave(boardId: string, identity: { connectionId: string; userId: string }): Promise<void> {
    await this.presence.remove(boardId, identity.connectionId);
    this.rooms.emitToBoard(boardId, ServerEvent.presenceLeft, {
      boardId,
      connectionId: identity.connectionId,
      userId: identity.userId,
    } satisfies PresenceLeft);
  }

  /** Remote selection indicators (spec 11). Element ids are not checked: they only highlight what others see. */
  async select(boardId: string, identity: ConnectionIdentity, elementIds: string[]): Promise<void> {
    const records = await this.presence.list(boardId);
    const current = records.find((r) => r.connectionId === identity.connectionId);
    const record: PresenceRecord = {
      ...(current ?? {
        connectionId: identity.connectionId,
        userId: identity.userId,
        displayName: identity.displayName,
        color: presenceColor(identity.userId),
      }),
      selection: elementIds,
      lastActiveAt: this.clock.now().toISOString(),
    };
    await this.presence.put(boardId, record, PRESENCE_TTL_SECONDS);
    this.rooms.emitToBoard(
      boardId,
      ServerEvent.selection,
      {
        boardId,
        connectionId: identity.connectionId,
        userId: identity.userId,
        elementIds,
      } satisfies SelectionUpdated,
      identity.connectionId,
    );
  }

  /** Keeps presence alive (heartbeat, activity); re-creates it if it expired meanwhile. */
  async touch(boardId: string, identity: ConnectionIdentity): Promise<void> {
    if (!(await this.presence.touch(boardId, identity.connectionId, PRESENCE_TTL_SECONDS))) {
      await this.enter(boardId, identity);
    }
  }

  /**
   * Re-evaluates board access of open connections after permission changes (spec 12: active unauthorized connections
   * must leave the rooms). Connections that lost access are removed and told; the others learn whether they can
   * still edit. Idempotent.
   */
  async revalidate(filter: ConnectionFilter): Promise<void> {
    for (const connection of await this.rooms.connections(filter)) {
      const access = await this.boards.access(connection.boardId, connection.userId);
      if (access?.canView) {
        this.rooms.emitToConnection(connection.connectionId, ServerEvent.accessChanged, {
          boardId: connection.boardId,
          canEdit: access.canEdit,
        } satisfies AccessChanged);
        continue;
      }
      await this.rooms.leaveBoard(connection.connectionId, connection.boardId);
      this.rooms.emitToConnection(connection.connectionId, ServerEvent.accessRevoked, {
        boardId: connection.boardId,
      } satisfies AccessRevoked);
      await this.leave(connection.boardId, connection);
    }
  }
}
