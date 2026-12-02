# ADR-008 – WebSocket Communication with Socket.IO

- **Status:** Accepted — implemented in Phase 6
- **Date:** 2026-12-02

## Context

Interactive editing needs low-latency bidirectional messaging: operation submissions with acknowledgements, broadcasts,
presence, cursors and selections (spec 11). The specification prescribes Socket.IO with NestJS gateways.

## Decision

- **Packages (pinned):** `@nestjs/websockets` and `@nestjs/platform-socket.io` 12.6.3 (peer `@nestjs/core` 12),
  `socket.io` / `socket.io-client` 4.8.4. One gateway (`BoardGateway`, Collaboration module) on the default namespace,
  path `/socket.io` (already routed by Nginx with upgrade headers and 1 h timeouts).
- **Server settings** (`RealtimeIoAdapter`): message limit 2 MB (operation batches), CORS and **Origin validation** — a
  present `Origin` must equal the web app's origin (same rule as the REST CSRF guard).
- **Authentication in the handshake:** the HttpOnly session cookie (`board_at`) — or `auth.token` for tools/tests — is
  verified through the Identity module's `SessionAuthenticator` port (signature, expiry, revocation list). Connections
  outlive access tokens, so every request re-checks that the session is still active (not revoked, not expired);
  otherwise the request fails with `UNAUTHENTICATED` and the server closes the connection. The client then refreshes the
  session over REST and reconnects (Socket.IO does not reconnect after a server-side disconnect or a rejected handshake).
- **Rooms:** `board:{boardId}` (joined only after `BoardDirectory` grants view access) and `user:{userId}` (joined at
  connection, for notifications in Phase 8). Room membership never replaces authorization: every operation goes through
  the command handler's permission check.
- **Request/response** via Socket.IO acknowledgements with `RealtimeAck<T> = { ok: true, data } | { ok: false, error }`;
  `error` is the REST `ErrorResponse` (plus `conflicts` for version conflicts), produced by the shared `toErrorResponse`.
  Payloads are validated with the Zod schemas from `@board/contracts` (`realtime/index.ts`).
- **Rate limiting per connection** (token buckets in the gateway): operations 10/s (burst 20), sync and room requests
  2/s, cursors 30/s (excess dropped silently), selections 10/s, heartbeats 1/s. REST keeps the Redis-backed throttler
  (`HttpThrottlerGuard` skips non-HTTP contexts).
- **Cursors** are relayed as volatile messages (dropped under backpressure) and never stored; clients throttle them to
  one per 50 ms.

## Alternatives

- **Raw `ws` / native WebSocket:** less overhead, but no rooms, acknowledgements, reconnection or polling fallback — all
  of which we would rebuild.
- **Server-Sent Events + REST:** one-way only; submissions and presence would need extra requests.

## Consequences

- The protocol is documented in `docs/WEBSOCKET_PROTOCOL.md`; contracts are shared with the client.
- In-memory rate limiting and rooms assume one API instance (spec 27: the MVP supports one backend instance). Scaling
  out requires the Socket.IO Redis adapter and Redis-backed limits (ADR-012).
