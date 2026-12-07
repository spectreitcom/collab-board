import {
  type AccessChanged,
  type BoardJoined,
  type BoardOperationRequest,
  type BoardOperationResult,
  type CanvasChangesResponse,
  type CanvasSnapshot,
  type CommentThreadDeleted,
  type CommentThreadUpserted,
  ClientEvent,
  CURSOR_THROTTLE_MS,
  type CursorUpdated,
  type ErrorCode,
  type OperationCommitted,
  PRESENCE_HEARTBEAT_MS,
  type PresenceJoined,
  type PresenceLeft,
  type RealtimeAck,
  type RealtimeError,
  REALTIME_PATH,
  type SelectionUpdated,
  ServerEvent,
} from '@board/contracts';
import { ApiError } from '@board/api-client';
import { screenToWorld } from '@board/canvas-engine';
import { io, type Socket } from 'socket.io-client';

import { connectCanvasSync } from '~/features/canvas/sync/connect-canvas-sync';
import { useSelectionStore, useViewportStore } from '~/features/canvas/stores';
import { canvasApi, usersApi } from '~/services/api-client';

import { usePresenceStore } from '../stores/presence-store';
import { RevisionStream } from './revision-stream';

const REQUEST_TIMEOUT_MS = 10_000;
const SELECTION_DEBOUNCE_MS = 100;
const REAUTH_DELAYS_MS = [500, 2_000, 5_000, 15_000, 30_000];

const STATUS_BY_CODE: Partial<Record<ErrorCode, number>> = {
  VALIDATION_FAILED: 422,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  VERSION_CONFLICT: 409,
  RATE_LIMITED: 429,
  PAYLOAD_TOO_LARGE: 413,
  INTERNAL_ERROR: 500,
};

/** Turns a rejected acknowledgement into the same error REST calls produce (conflicts stay in `body`). */
function toApiError(error: RealtimeError): ApiError {
  return new ApiError(
    STATUS_BY_CODE[error.code] ?? 500,
    error.code,
    error.message,
    error.details ?? [],
    error.correlationId,
    error.reason,
    error,
  );
}

export interface BoardSessionCallbacks {
  /** Board permissions may have changed (reload them). */
  onAccessChanged: (change: AccessChanged) => void;
  /** Access to the board was revoked during the session. */
  onAccessRevoked: () => void;
}

/** Live events the board session forwards to feature code (e.g. comments) without owning their handling. */
export interface BoardSessionListener {
  onThreadUpserted?: (event: CommentThreadUpserted) => void;
  onThreadDeleted?: (event: CommentThreadDeleted) => void;
  /** The socket rejoined the board room after a reconnect (events may have been missed). */
  onReconnected?: () => void;
}

const listeners = new Set<BoardSessionListener>();

/** Subscribes to the forwarded board events; returns the unsubscribe function. */
export function subscribeBoardSession(listener: BoardSessionListener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

let reportCursor: ((screenPoint: { x: number; y: number } | null) => void) | null = null;

/** Reports the local pointer (screen coordinates over the canvas, or null) to the other collaborators. */
export function trackCursor(screenPoint: { x: number; y: number } | null): void {
  reportCursor?.(screenPoint);
}

/**
 * The editor's connection to the board (spec 11): the Socket.IO room for live operations, presence, cursors and
 * selections, and the canvas sync that saves local changes. Live events are applied strictly in revision order;
 * gaps are replayed from the operation journal (`board:sync:request`) and, when that fails, the editor falls back to
 * a fresh snapshot. Local batches are submitted over the socket (REST while disconnected); unacknowledged batches are
 * re-sent with their original ids.
 *
 * Call after the canvas store was started with `snapshot`; the returned disconnect must run before the stores reset.
 */
export function connectBoardSession(
  boardId: string,
  snapshot: CanvasSnapshot,
  callbacks: BoardSessionCallbacks,
): () => void {
  const clientId = crypto.randomUUID();
  const presence = usePresenceStore.getState;
  presence().reset();

  const socket: Socket = io(window.location.origin, {
    path: REALTIME_PATH,
    withCredentials: true,
    autoConnect: false,
    transports: ['websocket', 'polling'],
    // Reconnect quickly after short outages (default backoff grows to 5 s).
    reconnectionDelayMax: 3_000,
  });

  async function request<T>(event: string, payload: unknown): Promise<T> {
    let ack: RealtimeAck<T>;
    try {
      ack = (await socket
        .timeout(REQUEST_TIMEOUT_MS)
        .emitWithAck(event, payload)) as RealtimeAck<T>;
    } catch {
      // No acknowledgement (lost connection or timeout): the caller may retry with the same ids.
      throw new ApiError(0, 'NETWORK_ERROR', 'No response from the server');
    }
    if (!ack.ok) throw toApiError(ack.error);
    return ack.data;
  }

  const { sync, disconnect: disconnectSync } = connectCanvasSync(boardId, snapshot, clientId, {
    apply: (batch: BoardOperationRequest): Promise<BoardOperationResult> =>
      socket.connected
        ? request<BoardOperationResult>(ClientEvent.submit, batch)
        : canvasApi.apply(batch),
  });

  const stream = new RevisionStream(
    snapshot.revision,
    (operation) => {
      sync.setRevision(operation.revision);
      // Own batches are confirmed through their acknowledgement.
      if (operation.clientId !== clientId) sync.applyRemote(operation.elements);
    },
    (afterRevision) => void catchUp(afterRevision),
  );

  // Gap recovery: one replay at a time; a failed replay falls back to a full snapshot.
  let catchingUp = false;
  async function catchUp(afterRevision: string): Promise<void> {
    if (catchingUp || !socket.connected) return;
    catchingUp = true;
    try {
      let after = afterRevision;
      for (;;) {
        const changes = await request<CanvasChangesResponse>(ClientEvent.sync, {
          boardId,
          afterRevision: after,
        });
        stream.receiveAll(changes.operations);
        if (!changes.hasMore || stream.revision === after) break;
        after = stream.revision;
      }
      if (stream.waiting) await reloadSnapshot();
    } catch {
      await reloadSnapshot().catch(() => undefined);
    } finally {
      catchingUp = false;
    }
  }

  async function reloadSnapshot(): Promise<void> {
    const fresh = await canvasApi.snapshot(boardId);
    sync.resetFromSnapshot(fresh);
    stream.reset(fresh.revision);
  }

  // Joining (and re-joining after reconnecting).
  let joinedBefore = false;
  socket.on('connect', () => {
    reauthAttempt = 0;
    void (async () => {
      try {
        const joined = await request<BoardJoined>(ClientEvent.join, { boardId });
        presence().setConnection('live');
        presence().joined(joined.connectionId, joined.presence);
        // Back in the room: only now are live events guaranteed, so listeners may refetch what they missed.
        if (joinedBefore) for (const listener of listeners) listener.onReconnected?.();
        joinedBefore = true;
        if (BigInt(joined.revision) > BigInt(stream.revision)) await catchUp(stream.revision);
        sendSelection();
        void sync.flush();
      } catch (error) {
        if (error instanceof ApiError && error.code === 'NOT_FOUND') revoke();
      }
    })();
  });

  // Session handling: the handshake uses the session cookie; refresh it and reconnect when it expired.
  let reauthAttempt = 0;
  let reauthTimer: ReturnType<typeof setTimeout> | null = null;
  function reconnectAfterRefresh(): void {
    if (reauthTimer || presence().revoked) return;
    const delay = REAUTH_DELAYS_MS[Math.min(reauthAttempt, REAUTH_DELAYS_MS.length - 1)]!;
    reauthAttempt += 1;
    reauthTimer = setTimeout(() => {
      reauthTimer = null;
      void usersApi
        .me()
        .catch(() => undefined)
        .finally(() => socket.connect());
    }, delay);
  }

  socket.on('connect_error', (error: Error & { data?: { code?: string } }) => {
    presence().setConnection(socket.active ? 'reconnecting' : 'offline');
    if (!socket.active || error.data?.code === 'UNAUTHENTICATED') reconnectAfterRefresh();
  });
  socket.on('disconnect', (reason) => {
    presence().setConnection('reconnecting');
    // The server ended the connection (e.g. the session expired): Socket.IO does not reconnect by itself.
    if (reason === 'io server disconnect') reconnectAfterRefresh();
  });

  socket.on(ServerEvent.committed, (event: OperationCommitted) => {
    if (event.boardId === boardId) stream.receive(event.operation);
  });
  socket.on(ServerEvent.presenceJoined, (event: PresenceJoined) => {
    if (event.boardId === boardId) presence().upsert(event.presence);
  });
  socket.on(ServerEvent.presenceLeft, (event: PresenceLeft) => {
    if (event.boardId === boardId) presence().remove(event.connectionId);
  });
  socket.on(ServerEvent.cursor, (event: CursorUpdated) => {
    if (event.boardId !== boardId) return;
    presence().moveCursor(
      event.connectionId,
      event.x === null || event.y === null ? null : { x: event.x, y: event.y },
    );
  });
  socket.on(ServerEvent.selection, (event: SelectionUpdated) => {
    if (event.boardId === boardId) presence().select(event.connectionId, event.elementIds);
  });
  socket.on(ServerEvent.commentThreadUpserted, (event: CommentThreadUpserted) => {
    for (const listener of listeners) listener.onThreadUpserted?.(event);
  });
  socket.on(ServerEvent.commentThreadDeleted, (event: CommentThreadDeleted) => {
    for (const listener of listeners) listener.onThreadDeleted?.(event);
  });
  socket.on(ServerEvent.accessChanged, (event: AccessChanged) => {
    if (event.boardId === boardId) callbacks.onAccessChanged(event);
  });
  socket.on(ServerEvent.accessRevoked, (event: { boardId: string }) => {
    if (event.boardId === boardId) revoke();
  });

  function revoke(): void {
    presence().setRevoked();
    socket.disconnect();
    callbacks.onAccessRevoked();
  }

  // Cursor (throttled, world coordinates) and selection (debounced).
  let lastCursorAt = 0;
  let cursorTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingCursor: { x: number; y: number } | null = null;
  function emitCursor(): void {
    cursorTimer = null;
    lastCursorAt = Date.now();
    if (!socket.connected) return;
    socket.volatile.emit(ClientEvent.cursor, {
      boardId,
      x: pendingCursor?.x ?? null,
      y: pendingCursor?.y ?? null,
    });
  }
  reportCursor = (screenPoint) => {
    pendingCursor = screenPoint
      ? screenToWorld(screenPoint, useViewportStore.getState().viewport)
      : null;
    if (cursorTimer) return;
    const wait = Math.max(0, lastCursorAt + CURSOR_THROTTLE_MS - Date.now());
    cursorTimer = setTimeout(emitCursor, wait);
  };

  let selectionTimer: ReturnType<typeof setTimeout> | null = null;
  function sendSelection(): void {
    if (!socket.connected) return;
    const elementIds = useSelectionStore.getState().selectedIds.slice(0, 1_000);
    socket.emit(ClientEvent.selection, { boardId, elementIds });
  }
  const unsubscribeSelection = useSelectionStore.subscribe((state, previous) => {
    if (state.selectedIds === previous.selectedIds) return;
    if (selectionTimer) clearTimeout(selectionTimer);
    selectionTimer = setTimeout(sendSelection, SELECTION_DEBOUNCE_MS);
  });

  const heartbeat = setInterval(() => {
    if (socket.connected) socket.emit(ClientEvent.presence, { boardId });
  }, PRESENCE_HEARTBEAT_MS);

  socket.connect();

  return () => {
    clearInterval(heartbeat);
    if (selectionTimer) clearTimeout(selectionTimer);
    if (cursorTimer) clearTimeout(cursorTimer);
    if (reauthTimer) clearTimeout(reauthTimer);
    unsubscribeSelection();
    reportCursor = null;
    disconnectSync();
    // Let the final batch go out before closing the socket (it falls back to REST once disconnected).
    setTimeout(() => {
      socket.emit(ClientEvent.leave, { boardId });
      socket.disconnect();
    }, 0);
    presence().reset();
  };
}
