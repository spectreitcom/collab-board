# WebSocket protocol

> Status: **not implemented** — planned for Phase 6. This document captures the agreed design from spec section 11
> and will be completed with exact payload schemas (in `@board/contracts`) during implementation.

## Transport

- Socket.IO over `/socket.io/` (proxied by Nginx to the API, WebSocket upgrade enabled).
- Authentication during the handshake; the server derives the user id from the session and never trusts client-supplied ids.
- Rooms: `board:{boardId}` (board participants), `user:{userId}` (all connections of a user).
- Joining a room requires authorization; every subsequent operation is authorized again.

## Events

| Direction | Event                                                                                         | Purpose                                              |
| --------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| C → S     | `board:join` / `board:leave`                                                                  | Enter / leave a board room                           |
| C → S     | `board:operation:submit`                                                                      | Submit an operation batch                            |
| C → S     | `board:sync:request`                                                                          | Request missing operations since a revision          |
| C → S     | `cursor:move`, `selection:update`, `presence:update`                                          | Transient presence (throttled)                       |
| C ↔ S     | `element:preview`                                                                             | Temporary drag/resize previews (throttled, expiring) |
| S → C     | `board:joined`                                                                                | Join acknowledged with current revision              |
| S → C     | `board:operation:committed` / `board:operation:rejected`                                      | Result of an operation (broadcast after commit)      |
| S → C     | `board:sync:response`                                                                         | Missing operations or snapshot fallback              |
| S → C     | `board:access:revoked`                                                                        | Permissions revoked during an active connection      |
| S → C     | `cursor:updated`, `selection:updated`, `presence:updated`, `presence:joined`, `presence:left` | Presence                                             |

## Operation contract (spec section 11)

```ts
interface BoardOperation {
  operationId: string; // unique, used for idempotency (unique boardId + operationId)
  boardId: string;
  clientId: string;
  baseRevision: string; // decimal string
  operations: ElementOperation[];
}

interface ElementOperation {
  type: CanvasOperationType; // discriminated union with the payload
  elementId: string;
  expectedVersion?: number; // omitted for CREATE_ELEMENT
  payload: OperationPayload;
}
```

## Guarantees

- Server-authoritative; board-level monotonic revisions, element-level optimistic concurrency.
- Independent element changes are accepted even if the board revision moved; concurrent edits of the same element are rejected
  with an explicit conflict and the authoritative state.
- Persistent changes are broadcast only after the database transaction commits.
- Reconnection: authenticate, validate access, replay operations after the last applied revision, ignore duplicates, resubmit
  unacknowledged operations with their original ids, fall back to a full snapshot when replay is unavailable.
- Errors use the same `ErrorResponse` contract as REST.
