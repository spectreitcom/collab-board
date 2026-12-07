# WebSocket protocol

> Real-time collaboration (spec 11, ADR-007, ADR-008, ADR-012). Contracts: `packages/contracts/src/realtime/index.ts`
> (Zod schemas shared by the API and the web app). Server: `apps/api/src/modules/collaboration`. Client:
> `apps/web/src/features/collaboration/realtime/board-session.ts`.

## Connection

- Socket.IO 4, path **`/socket.io`** (same origin, routed by Nginx to the API), default namespace.
- **Authentication:** the session cookie `board_at` is sent with the handshake (`withCredentials`). Tools may pass
  `auth: { token }` instead. A missing/invalid/revoked token rejects the handshake with
  `connect_error` and `error.data = { code: 'UNAUTHENTICATED' }`.
- **Origin:** a present `Origin` header must equal `WEB_URL`'s origin; otherwise the handshake is refused.
- **Message size:** at most 2 MB.
- Connections to the default namespace join board rooms `board:{boardId}` with `board:join`; they no longer join a `user:{userId}` room (user-targeted events go to the `/notifications` namespace, below).
- Requests with a response use Socket.IO acknowledgements: `RealtimeAck<T>`

```ts
type RealtimeAck<T> =
  { ok: true; data: T } | { ok: false; error: ErrorResponse & { conflicts?: ElementConflict[] } };
```

`error` follows the REST error contract (`docs/API.md`): `code`, optional `reason`, `message`, `details`.
`UNAUTHENTICATED` (session revoked or expired) is followed by the server closing the connection; refresh the session over
REST and reconnect.

## Client → server

| Event                    | Payload                                    | Ack data                                                               | Notes                                                                                                               |
| ------------------------ | ------------------------------------------ | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `board:join`             | `{ boardId }`                              | `BoardJoined { boardId, connectionId, revision, canEdit, presence[] }` | Requires view access (`NOT_FOUND` otherwise). Joins the room, then reports the current revision.                    |
| `board:leave`            | `{ boardId }`                              | `null`                                                                 | Removes presence.                                                                                                   |
| `board:operation:submit` | `BoardOperationRequest` (≤ 200 operations) | `BoardOperationResult { operationId, revision, elements, duplicate }`  | Same command as `POST /boards/:id/operations`; idempotent by `operationId`; `VERSION_CONFLICT` carries `conflicts`. |
| `board:sync:request`     | `{ boardId, afterRevision }`               | `CanvasChangesResponse { revision, operations[], hasMore }`            | Journal replay (≤ 500 batches per call).                                                                            |
| `cursor:move`            | `{ boardId, x, y }` (world; `null` = left) | —                                                                      | Volatile; throttle to ≤ 1 per 50 ms. Requires joining the board.                                                    |
| `selection:update`       | `{ boardId, elementIds[] }` (≤ 1000)       | `null`                                                                 | Stored in presence.                                                                                                 |
| `presence:update`        | `{ boardId }`                              | `null`                                                                 | Heartbeat every 20 s (presence TTL 60 s).                                                                           |

## Server → client

| Event                       | Payload                                           | Sent to                                                          |
| --------------------------- | ------------------------------------------------- | ---------------------------------------------------------------- |
| `board:operation:committed` | `{ boardId, operation: CommittedBoardOperation }` | Board room, **sender included**, after commit (REST commits too) |
| `presence:joined`           | `{ boardId, presence }`                           | Board room except the joining connection                         |
| `presence:left`             | `{ boardId, connectionId, userId }`               | Board room                                                       |
| `cursor:updated`            | `{ boardId, connectionId, userId, x, y }`         | Board room except the sender (volatile)                          |
| `selection:updated`         | `{ boardId, connectionId, userId, elementIds }`   | Board room except the sender                                     |
| `board:access:changed`      | `{ boardId, canEdit }`                            | Connections whose permissions were re-checked                    |
| `board:access:revoked`      | `{ boardId }`                                     | Connections that lost access (removed from the room)             |
| `comment:thread-upserted`   | `{ thread: CommentThread }`                       | Board room, after a comment write committed (Phase 8.3)          |
| `comment:thread-deleted`    | `{ boardId, threadId }`                           | Board room, after a thread was deleted (Phase 8.3)               |

`presence:updated` is reserved in the contracts and not sent yet. `element:preview` (live drag previews) is not
implemented: drags are committed when they end.

### Comment events (Phase 8.3)

Comment threads are written over REST only (`docs/API.md`); the socket just announces the result to the board room.
Comments stay out of the canvas operation stream: no revision and no journal entry. After a write commits, the server
reads the thread again and sends the full `CommentThread` (it carries `version`, so clients drop an older copy that
arrives late); a thread that is gone (or vanished before it could be read) is announced with `comment:thread-deleted`.
Broadcasts are best effort: a failure is logged, and clients refetch the thread list after `board:join` on reconnect.
Threads of a board are only sent to members of its room, which already require view access. Mind maps have no comments.

## Client algorithm

1. Load the snapshot over REST (`GET /boards/:id/canvas`, revision _S_), start the editor, connect, `board:join`.
2. Track the applied revision _R_ (initially _S_). For each `board:operation:committed`: ignore revisions ≤ _R_; apply
   _R_ + 1 (and buffered successors); buffer later revisions and request `board:sync:request { afterRevision: R }`.
   If the joined revision is above _R_, request the difference right away.
3. Batches from this editor (`clientId`) are only used to advance _R_ — they were confirmed through their
   acknowledgement. Other batches update the editor, except for elements with unsaved or in-flight local changes: their
   next batch still carries the edited version, so the server reports the conflict.
4. Submit local batches with `board:operation:submit` (REST while disconnected). Without an acknowledgement (timeout,
   disconnect) re-send the **same** batch; the server applies it once.
5. On `VERSION_CONFLICT`: replace the conflicting elements with `conflicts[].element` (remove when `null` or deleted),
   tell the user, re-derive and send the rest.
6. If replay fails or leaves a gap, reload the snapshot and continue from its revision.
7. After reconnecting: `board:join` again (step 2 recovers missed revisions) and flush pending batches.

Property patches merge shallowly per property, so concurrent edits of different columns of the same `ENTITY` conflict as one
property (`columns`): one edit wins and the other is reported as a version conflict. The same holds for the `attributes` /
`methods` lists of a `UML_CLASS`, the `activations` of a `LIFELINE` and the `lanes` of a pool (`FRAME`).

## Authorization during a session

Permission changes reach open connections through the outbox: board visibility changes, explicit board permissions granted/changed/revoked, archive/restore/delete and
workspace membership changes re-check every affected connection. Connections that can no longer view the board receive
`board:access:revoked` and leave the room; others receive `board:access:changed` (e.g. `canEdit: false` after
archiving). Every submitted operation is authorized again by the command handler regardless of room membership.

## Limits

Per connection (token buckets): operations 10/s (burst 20), sync and join/leave 2/s (burst 10), cursors 30/s (excess
dropped), selections 10/s, heartbeats 1/s. Exceeding a limit returns `RATE_LIMITED`.

## `/notifications` namespace (Phase 8.2, spec 17)

Same Socket.IO server and path (`/socket.io`), namespace **`/notifications`** (`NOTIFICATIONS_NAMESPACE`). The handshake is
authenticated exactly like the default namespace (session cookie `board_at` or `auth: { token }`, `Origin` check, same
`UNAUTHENTICATED` rejection). Each connection joins `user:{userId}` of this namespace. The namespace is server → client
only: it handles no client messages.

| Event                   | Payload                         | Sent to                                                                                                                                         |
| ----------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `notification:created`  | `{ notification, unreadCount }` | All sockets of the recipient                                                                                                                    |
| `notifications:changed` | `{ unreadCount }`               | All sockets of the user, after a notification was marked read (one, all, or by accepting its invitation), superseded by a re-invite, or deleted |

- Events are pushed only after the creating transaction commits (outbox consumers; the user-targeted channel is the
  `USER_CHANNEL` port, implemented over this namespace).
- `notifications:changed` carries only the new unread count; other tabs refetch the list (there are no
  `notification:read` / `notification:deleted` events).
- There is no replay protocol. On every (re)connect the client refetches the unread count and the first page
  (`GET /notifications`, `GET /notifications/unread-count`).
- When a session ends (logout, session revoke, password change, refresh-token reuse — `UserSessionRevoked`), the sockets
  authenticated by that session are disconnected, because this namespace never receives client messages that would
  re-check the session.
- Single instance only (no Socket.IO adapter, ADR-012): a notification is delivered to the sockets connected to the
  instance that processed the event.
