# ADR-012 – Redis Cache and Presence

- **Status:** Accepted — implemented in Phase 6 (presence); earlier phases use Redis for rate limiting, the session
  revocation list and link preview caching
- **Date:** 2026-12-02

## Context

Presence (who is on a board, their colour and selection) is transient, changes often and must disappear when a
connection dies without a clean disconnect (spec 11, 27). It must not be stored in PostgreSQL, and Redis must never be
the source of truth for canvas content.

## Decision

- **Presence keys:** `presence:board:{boardId}:{connectionId}` → JSON `{ connectionId, userId, displayName, color,
selection, lastActiveAt }` with a **60 s TTL**. Refreshed by activity (operations, cursor moves — at most every 15 s
  per board) and by a client heartbeat every 20 s. One user may have several connections (tabs); each has its own key.
- **Listing** a board's presence uses `SCAN MATCH presence:board:{boardId}:*` + `MGET` (small sets; no secondary index).
- **Lifecycle:** written on `board:join`, updated on `selection:update`, deleted on `board:leave`, disconnect or access
  revocation; `presence:joined` / `presence:left` / `selection:updated` notify the room. Entries of crashed connections
  expire by TTL. On startup the single API instance clears all presence keys (no connection survives a restart).
- **Cursors** are not stored at all (relayed only).
- **Other Redis uses (unchanged):** REST rate limiting (`RedisThrottlerStorage`), revoked sessions
  (`auth:revoked-session:*`, TTL = access token lifetime), link previews (24 h). Rate limits for WebSocket messages are
  in-memory per connection (ADR-008).
- **Not used:** Redis Pub/Sub for durable delivery (spec 27). Committed operations are recovered from the PostgreSQL
  journal, never from Redis.

## Alternatives

- **In-memory presence:** simplest for one instance, but lost on restart without expiry semantics and unusable once
  scaled out.
- **Redis hashes with per-field TTL** (`HEXPIRE`, Redis 7.4+): fewer keys, but ties us to newer Redis features for little
  gain at MVP scale.

## Consequences

- A crashed connection may appear present for up to 60 s.
- Horizontal scaling needs the Socket.IO Redis adapter, Redis-backed per-connection limits and removing the startup
  cleanup (it would delete other instances' presence).
