import {
  type BoardJoined,
  type BoardOperationRequest,
  BoardOperationRequestSchema,
  type BoardOperationResult,
  BoardRoomRequestSchema,
  type CanvasChangesResponse,
  ClientEvent,
  type CursorUpdated,
  CursorMoveSchema,
  type RealtimeAck,
  type RealtimeError,
  SelectionUpdateSchema,
  ServerEvent,
  SyncRequestSchema,
} from '@board/contracts';
import { Inject, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayDisconnect,
  type OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import type { Server } from 'socket.io';
import type { z } from 'zod';

import {
  SESSION_AUTHENTICATOR,
  type SessionAuthenticator,
  USER_DIRECTORY,
  type UserDirectory,
} from '../../../shared/application';
import { toErrorResponse } from '../../../shared/presentation/http/global-exception.filter';
import { ZodValidationPipe } from '../../../shared/presentation/http/zod-validation.pipe';
import {
  ApplyBoardOperationsCommand,
  GetCanvasChangesQuery,
  GetCanvasRevisionQuery,
} from '../../canvas/application';
import {
  CollaborationService,
  type ConnectionIdentity,
  PRESENCE_STORE,
  type PresenceStore,
} from '../application';
import { NotInBoardRoomException, TokenBucket } from '../domain';
import {
  type BoardSocket,
  boardRoom,
  SocketIoRooms,
  userRoom,
} from '../infrastructure/socket-io.rooms';
import { handshakeToken } from './handshake';

/** Per-connection limits (spec 11 "Rate-limit WebSocket messages"): burst capacity, refill per second. */
const LIMITS = {
  operation: [20, 10],
  sync: [10, 2],
  room: [10, 2],
  cursor: [30, 30],
  selection: [20, 10],
  presence: [5, 1],
} as const satisfies Record<string, readonly [number, number]>;
type LimitCategory = keyof typeof LIMITS;

/** Presence is refreshed by activity at most this often per board. */
const TOUCH_INTERVAL_MS = 15_000;

const RATE_LIMITED: RealtimeError = { code: 'RATE_LIMITED', message: 'Too many messages' };

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  return new ZodValidationPipe(schema).transform(value);
}

/**
 * Real-time transport (spec 11, ADR-008). Deliberately thin: authenticates the handshake, validates payloads,
 * rate-limits per connection and dispatches to the Canvas commands/queries and the Collaboration service. Requests
 * answer through Socket.IO acknowledgements with `RealtimeAck`; errors use the REST error contract.
 */
@WebSocketGateway()
export class BoardGateway implements OnGatewayInit, OnGatewayDisconnect, OnApplicationBootstrap {
  private readonly logger = new Logger(BoardGateway.name);
  private readonly limiters = new WeakMap<BoardSocket, Map<LimitCategory, TokenBucket>>();
  private readonly touchedAt = new WeakMap<BoardSocket, Map<string, number>>();

  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
    private readonly collaboration: CollaborationService,
    private readonly rooms: SocketIoRooms,
    @Inject(SESSION_AUTHENTICATOR) private readonly sessions: SessionAuthenticator,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(PRESENCE_STORE) private readonly presence: PresenceStore,
  ) {}

  afterInit(server: Server): void {
    this.rooms.attach(server);
    // Handshake authentication: the session cookie (same token and checks as REST).
    server.use((socket, next) => {
      void (async () => {
        const token = handshakeToken(socket.handshake);
        const session = token ? await this.sessions.authenticate(token) : null;
        if (!session) {
          const error = new Error('Authentication required') as Error & { data: unknown };
          error.data = { code: 'UNAUTHENTICATED' };
          next(error);
          return;
        }
        const [user] = await this.users.findByIds([session.userId]);
        (socket as BoardSocket).data = {
          userId: session.userId,
          sessionId: session.sessionId,
          displayName: user?.displayName ?? 'Someone',
          boards: new Map(),
        };
        await socket.join(userRoom(session.userId));
        next();
      })().catch((error: unknown) => {
        this.logger.error({ err: error }, 'WebSocket handshake failed');
        next(new Error('Internal server error'));
      });
    });
  }

  /** Single instance (ADR-012): no connection survives a restart, so presence left by the previous run is stale. */
  async onApplicationBootstrap(): Promise<void> {
    await this.presence.clear();
  }

  async handleDisconnect(socket: BoardSocket): Promise<void> {
    const identity = this.identity(socket);
    if (!identity) return;
    for (const boardId of [...socket.data.boards.keys()]) {
      await this.collaboration.leave(boardId, identity).catch((error: unknown) => {
        this.logger.warn({ err: error, boardId }, 'Could not remove presence');
      });
    }
    socket.data.boards.clear();
  }

  @SubscribeMessage(ClientEvent.join)
  join(
    @ConnectedSocket() socket: BoardSocket,
    @MessageBody() body: unknown,
  ): Promise<RealtimeAck<BoardJoined>> {
    return this.respond(socket, 'room', async (identity) => {
      const { boardId } = parse(BoardRoomRequestSchema, body);
      const access = await this.collaboration.authorizeJoin(boardId, identity);
      // Join the room before reading the revision: every later commit reaches this connection.
      await socket.join(boardRoom(boardId));
      socket.data.boards.set(boardId, access.workspaceId);
      const presence = await this.collaboration.enter(boardId, identity);
      const revision = await this.queries.execute<GetCanvasRevisionQuery, string>(
        new GetCanvasRevisionQuery(identity.userId, boardId),
      );
      return { boardId, connectionId: socket.id, revision, canEdit: access.canEdit, presence };
    });
  }

  @SubscribeMessage(ClientEvent.leave)
  leave(
    @ConnectedSocket() socket: BoardSocket,
    @MessageBody() body: unknown,
  ): Promise<RealtimeAck<null>> {
    return this.respond(socket, 'room', async (identity) => {
      const { boardId } = parse(BoardRoomRequestSchema, body);
      if (!socket.data.boards.delete(boardId)) return null;
      await socket.leave(boardRoom(boardId));
      await this.collaboration.leave(boardId, identity);
      return null;
    });
  }

  /** Same command handler as `POST /boards/:id/operations` (spec 20); the broadcast follows the commit. */
  @SubscribeMessage(ClientEvent.submit)
  submit(
    @ConnectedSocket() socket: BoardSocket,
    @MessageBody() body: unknown,
  ): Promise<RealtimeAck<BoardOperationResult>> {
    return this.respond(socket, 'operation', async (identity) => {
      const batch: BoardOperationRequest = parse(BoardOperationRequestSchema, body);
      await this.collaboration.requireActiveSession(identity);
      const result = await this.commands.execute<ApplyBoardOperationsCommand, BoardOperationResult>(
        new ApplyBoardOperationsCommand(identity.userId, batch.boardId, batch),
      );
      void this.touch(socket, batch.boardId, identity);
      return result;
    });
  }

  @SubscribeMessage(ClientEvent.sync)
  sync(
    @ConnectedSocket() socket: BoardSocket,
    @MessageBody() body: unknown,
  ): Promise<RealtimeAck<CanvasChangesResponse>> {
    return this.respond(socket, 'sync', async (identity) => {
      const { boardId, afterRevision } = parse(SyncRequestSchema, body);
      await this.collaboration.requireActiveSession(identity);
      return this.queries.execute<GetCanvasChangesQuery, CanvasChangesResponse>(
        new GetCanvasChangesQuery(identity.userId, boardId, BigInt(afterRevision)),
      );
    });
  }

  /** Live cursors: relayed to the room (volatile — dropped under backpressure), never stored. */
  @SubscribeMessage(ClientEvent.cursor)
  cursor(@ConnectedSocket() socket: BoardSocket, @MessageBody() body: unknown): void {
    const identity = this.identity(socket);
    if (!identity || !this.allow(socket, 'cursor')) return;
    const parsed = CursorMoveSchema.safeParse(body);
    if (!parsed.success || !socket.data.boards.has(parsed.data.boardId)) return;
    const { boardId, x, y } = parsed.data;
    socket.to(boardRoom(boardId)).volatile.emit(ServerEvent.cursor, {
      boardId,
      connectionId: socket.id,
      userId: identity.userId,
      x,
      y,
    } satisfies CursorUpdated);
    void this.touch(socket, boardId, identity);
  }

  @SubscribeMessage(ClientEvent.selection)
  selection(
    @ConnectedSocket() socket: BoardSocket,
    @MessageBody() body: unknown,
  ): Promise<RealtimeAck<null>> {
    return this.respond(socket, 'selection', async (identity) => {
      const { boardId, elementIds } = parse(SelectionUpdateSchema, body);
      if (!socket.data.boards.has(boardId)) throw new NotInBoardRoomException();
      await this.collaboration.select(boardId, identity, elementIds);
      return null;
    });
  }

  /** Heartbeat keeping presence alive while the user is idle. */
  @SubscribeMessage(ClientEvent.presence)
  heartbeat(
    @ConnectedSocket() socket: BoardSocket,
    @MessageBody() body: unknown,
  ): Promise<RealtimeAck<null>> {
    return this.respond(socket, 'presence', async (identity) => {
      const { boardId } = parse(BoardRoomRequestSchema, body);
      if (!socket.data.boards.has(boardId)) throw new NotInBoardRoomException();
      await this.collaboration.touch(boardId, identity);
      return null;
    });
  }

  private identity(socket: BoardSocket): ConnectionIdentity | null {
    const data = socket.data as Partial<BoardSocket['data']> | undefined;
    if (!data?.userId || !data.sessionId) return null;
    return {
      connectionId: socket.id,
      userId: data.userId,
      sessionId: data.sessionId,
      displayName: data.displayName ?? 'Someone',
    };
  }

  private allow(socket: BoardSocket, category: LimitCategory): boolean {
    let buckets = this.limiters.get(socket);
    if (!buckets) {
      buckets = new Map();
      this.limiters.set(socket, buckets);
    }
    let bucket = buckets.get(category);
    if (!bucket) {
      const [capacity, perSecond] = LIMITS[category];
      bucket = new TokenBucket(capacity, perSecond, Date.now());
      buckets.set(category, bucket);
    }
    return bucket.take(Date.now());
  }

  private async touch(socket: BoardSocket, boardId: string, identity: ConnectionIdentity) {
    let touched = this.touchedAt.get(socket);
    if (!touched) {
      touched = new Map();
      this.touchedAt.set(socket, touched);
    }
    const now = Date.now();
    if (now - (touched.get(boardId) ?? 0) < TOUCH_INTERVAL_MS) return;
    touched.set(boardId, now);
    await this.collaboration.touch(boardId, identity).catch(() => undefined);
  }

  private async respond<T>(
    socket: BoardSocket,
    category: LimitCategory,
    work: (identity: ConnectionIdentity) => Promise<T>,
  ): Promise<RealtimeAck<T>> {
    const identity = this.identity(socket);
    if (!identity) return { ok: false, error: { code: 'UNAUTHENTICATED', message: 'Sign in' } };
    if (!this.allow(socket, category)) return { ok: false, error: RATE_LIMITED };
    try {
      return { ok: true, data: await work(identity) };
    } catch (error) {
      const { status, body } = toErrorResponse(error);
      if (status >= 500) this.logger.error({ err: error }, 'WebSocket request failed');
      // An ended session cannot continue on this connection: the client signs in again and reconnects.
      if (body.code === 'UNAUTHENTICATED') setTimeout(() => socket.disconnect(true), 0);
      return { ok: false, error: body };
    }
  }
}
