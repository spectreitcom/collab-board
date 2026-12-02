# ADR-007 – Server-Authoritative Collaboration

- **Status:** Accepted — implemented in Phase 6
- **Date:** 2026-12-02

## Context

Several users edit one board at the same time (spec 11). Their editors must converge to the same state, survive
disconnections and never silently lose another user's work. PostgreSQL already holds the canvas with element versions,
board revisions and an operation journal (ADR-009, ADR-010).

## Decision

- **The server is the source of truth.** Clients apply their own edits optimistically, submit them as operation batches
  and treat the server's committed state as authoritative. There is no client-to-client state exchange.
- **One write path.** `ApplyBoardOperationsCommand` (Canvas module) commits batches for REST and WebSocket alike. After the
  transaction commits, the handler publishes `CanvasOperationsAppliedEvent` (in-process); the Collaboration module
  broadcasts `board:operation:committed` to the board room, **sender included**, so every client sees every revision.
  Rejected batches are never broadcast.
- **Ordered application on the client.** `RevisionStream` applies batches strictly in revision order, ignores
  duplicates, buffers out-of-order batches and requests the missing revisions (`board:sync:request`, served from the
  journal). When replay fails or leaves a gap, the client loads a fresh snapshot (`resetFromSnapshot`).
- **Joining a board** subscribes to the room first and then reports the current revision; the client compares it with
  its snapshot revision and replays the difference, so nothing committed between loading the snapshot and joining is
  lost (spec 11: buffer live events while obtaining the snapshot).
- **Remote changes vs. local edits.** `CanvasSync.applyRemote` applies remote element states unless the element has
  unsaved or in-flight local changes; then the remote state is kept aside and the local batch is still based on the
  version the user edited, so the server reports a conflict (ADR-009) instead of the local change overwriting the remote
  one. Kept-aside states are applied once the local changes settle.
- **Own batches** are confirmed through their acknowledgement (or the idempotent re-submission's stored result); their
  broadcast only advances the revision. Lost acknowledgements are handled by re-sending with the same operation id.
- **Transport fallback.** Batches go over the socket while connected and over REST otherwise; both are idempotent.

## Alternatives

- **Peer-to-peer or CRDT-first sync** (Yjs): offline-first and character-level merging, but two sources of truth with
  PostgreSQL; deferred (ADR-016).
- **Broadcasting from the gateway** before or regardless of commit: violates spec 11 ("do not broadcast before the
  transaction has committed") and misses REST writes.
- **Excluding the sender from broadcasts:** saves one message per batch, but the sender would see gaps in the revision
  sequence and could not tell its own position in the order.

## Consequences

- Concurrent edits to the same element resolve to the committed version; the losing user is informed. Text is replaced
  as a whole.
- Broadcast delivery is best-effort (in-process, single instance); correctness relies on the journal replay, not on
  every event arriving.
- Clients keep a confirmed copy of every element (memory proportional to the board).
