import { z } from 'zod';

import { COORDINATE_LIMIT } from '../canvas/elements.js';
import {
  BoardOperationResultSchema,
  CanvasChangesResponseSchema,
  CommittedBoardOperationSchema,
  ElementConflictSchema,
} from '../canvas/operations.js';
import { ErrorResponseSchema } from '../common/errors.js';
import { IdSchema, RevisionSchema } from '../common/ids.js';

/*
 * Real-time collaboration protocol (spec 11, docs/WEBSOCKET_PROTOCOL.md). Socket.IO on `/socket.io`, authenticated by
 * the session cookie during the handshake. Requests use Socket.IO acknowledgements with `RealtimeAck`.
 */

export const REALTIME_PATH = '/socket.io';
/** Namespace delivering notifications (spec 17); the default namespace carries board collaboration. */
export const NOTIFICATIONS_NAMESPACE = '/notifications';

/** Client → server events. */
export const ClientEvent = {
  join: 'board:join',
  leave: 'board:leave',
  submit: 'board:operation:submit',
  sync: 'board:sync:request',
  cursor: 'cursor:move',
  selection: 'selection:update',
  presence: 'presence:update',
} as const;

/** Server → client events. */
export const ServerEvent = {
  committed: 'board:operation:committed',
  accessRevoked: 'board:access:revoked',
  accessChanged: 'board:access:changed',
  cursor: 'cursor:updated',
  selection: 'selection:updated',
  presenceJoined: 'presence:joined',
  presenceLeft: 'presence:left',
  presenceUpdated: 'presence:updated',
  /** Sent to the user's own room (`user:{id}`), spec 17. */
  notificationCreated: 'notification:created',
  notificationsChanged: 'notifications:changed',
  /** Comment threads of a board (to the board room). */
  commentThreadUpserted: 'comment:thread-upserted',
  commentThreadDeleted: 'comment:thread-deleted',
} as const;

/** Largest accepted Socket.IO message (operation batches with freehand strokes). */
export const REALTIME_MAX_MESSAGE_BYTES = 2_000_000;
/** Clients send cursor positions at most this often. */
export const CURSOR_THROTTLE_MS = 50;
/** Presence expires unless refreshed (any activity or a `presence:update` heartbeat). */
export const PRESENCE_TTL_SECONDS = 60;
export const PRESENCE_HEARTBEAT_MS = 20_000;
export const SELECTION_MAX_IDS = 1_000;

/** Error of a rejected request; version conflicts add the authoritative element states. */
export const RealtimeErrorSchema = ErrorResponseSchema.extend({
  conflicts: z.array(ElementConflictSchema).optional(),
});
export type RealtimeError = z.infer<typeof RealtimeErrorSchema>;

export function realtimeAckSchema<T extends z.ZodType>(data: T) {
  return z.discriminatedUnion('ok', [
    z.object({ ok: z.literal(true), data }),
    z.object({ ok: z.literal(false), error: RealtimeErrorSchema }),
  ]);
}
export type RealtimeAck<T> = { ok: true; data: T } | { ok: false; error: RealtimeError };

export const BoardRoomRequestSchema = z.strictObject({ boardId: IdSchema });
export type BoardRoomRequest = z.infer<typeof BoardRoomRequestSchema>;

/** A connection present on a board (transient, spec 11 "Presence"). One user may have several. */
export const PresenceSchema = z.object({
  connectionId: z.string(),
  userId: IdSchema,
  displayName: z.string(),
  /** `#rrggbb`, derived from the user id. */
  color: z.string(),
  selection: z.array(IdSchema),
  lastActiveAt: z.iso.datetime(),
});
export type Presence = z.infer<typeof PresenceSchema>;

export const BoardJoinedSchema = z.object({
  boardId: IdSchema,
  connectionId: z.string(),
  /** Current board revision when joining; events after it are delivered to the room from now on. */
  revision: RevisionSchema,
  canEdit: z.boolean(),
  presence: z.array(PresenceSchema),
});
export type BoardJoined = z.infer<typeof BoardJoinedSchema>;
export const BoardJoinAckSchema = realtimeAckSchema(BoardJoinedSchema);

export const OperationSubmitAckSchema = realtimeAckSchema(BoardOperationResultSchema);

export const SyncRequestSchema = z.strictObject({
  boardId: IdSchema,
  afterRevision: RevisionSchema,
});
export type SyncRequest = z.infer<typeof SyncRequestSchema>;
export const SyncAckSchema = realtimeAckSchema(CanvasChangesResponseSchema);

/** Broadcast to the board room after the transaction committed (sender included). */
export const OperationCommittedSchema = z.object({
  boardId: IdSchema,
  operation: CommittedBoardOperationSchema,
});
export type OperationCommitted = z.infer<typeof OperationCommittedSchema>;

const CoordinateSchema = z.number().min(-COORDINATE_LIMIT).max(COORDINATE_LIMIT);

/** World coordinates; null when the pointer left the canvas. */
export const CursorMoveSchema = z.strictObject({
  boardId: IdSchema,
  x: CoordinateSchema.nullable(),
  y: CoordinateSchema.nullable(),
});
export type CursorMove = z.infer<typeof CursorMoveSchema>;

export const CursorUpdatedSchema = z.object({
  boardId: IdSchema,
  connectionId: z.string(),
  userId: IdSchema,
  /** Null when the pointer left the canvas. */
  x: z.number().nullable(),
  y: z.number().nullable(),
});
export type CursorUpdated = z.infer<typeof CursorUpdatedSchema>;

export const SelectionUpdateSchema = z.strictObject({
  boardId: IdSchema,
  elementIds: z.array(IdSchema).max(SELECTION_MAX_IDS),
});
export type SelectionUpdate = z.infer<typeof SelectionUpdateSchema>;

export const SelectionUpdatedSchema = z.object({
  boardId: IdSchema,
  connectionId: z.string(),
  userId: IdSchema,
  elementIds: z.array(IdSchema),
});
export type SelectionUpdated = z.infer<typeof SelectionUpdatedSchema>;

export const PresenceJoinedSchema = z.object({ boardId: IdSchema, presence: PresenceSchema });
export type PresenceJoined = z.infer<typeof PresenceJoinedSchema>;

export const PresenceLeftSchema = z.object({
  boardId: IdSchema,
  connectionId: z.string(),
  userId: IdSchema,
});
export type PresenceLeft = z.infer<typeof PresenceLeftSchema>;

/** Full presence list of a board (sent after expired entries were removed). */
export const PresenceUpdatedSchema = z.object({
  boardId: IdSchema,
  presence: z.array(PresenceSchema),
});
export type PresenceUpdated = z.infer<typeof PresenceUpdatedSchema>;

/** The connection lost access to the board and was removed from its room. */
export const AccessRevokedSchema = z.object({ boardId: IdSchema });
export type AccessRevoked = z.infer<typeof AccessRevokedSchema>;

/** Board permissions may have changed (e.g. archived): reload the board's permissions. */
export const AccessChangedSchema = z.object({ boardId: IdSchema, canEdit: z.boolean() });
export type AccessChanged = z.infer<typeof AccessChangedSchema>;
