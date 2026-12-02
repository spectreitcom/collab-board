# ADR-010 – Canvas Operations and Revision Tracking

- **Status:** Accepted — implemented in Phase 5 (REST); Phase 6 adds the WebSocket transport on the same handler
- **Date:** 2026-12-02

## Context

The canvas is persisted relationally (spec 15: no event sourcing) but clients need an ordered, replayable stream of
changes for reconnection (spec 11), idempotent retries, a consistent initial snapshot, and deterministic element order.
Spec 10.2 forbids one aggregate for the whole canvas; multi-element operations must still be atomic.

## Decision

- **Operation batches.** Clients submit `BoardOperationRequest { operationId, boardId, clientId, baseRevision, operations }`
  with up to 200 element operations (discriminated union in `@board/contracts`: `CREATE_ELEMENT`, `UPDATE_ELEMENT`,
  `MOVE_ELEMENT`, `RESIZE_ELEMENT`, `ROTATE_ELEMENT`, `DELETE_ELEMENT`, `RESTORE_ELEMENT`, `REORDER_ELEMENT`). Group
  operations arrive with groups (Phase 7). The actor comes from the session; server-owned fields in drafts are dropped.
- **One command handler** (`ApplyBoardOperationsHandler`, Canvas module) for REST (`POST /boards/:id/operations`) and,
  from Phase 6, WebSocket. In one short transaction it:
  1. locks the board's `board_canvas_states` row (`INSERT … ON CONFLICT DO NOTHING`, then `SELECT … FOR UPDATE`) — commits
     of one board are serialized, other boards are unaffected;
  2. looks up `(board_id, operation_id)` in `board_operations` (unique) — an already committed batch returns its stored
     result with `duplicate: true` (a different user reusing the id gets `409 OPERATION_ID_REUSED`). The lookup happens
     after the lock, so concurrent duplicates are applied once;
  3. applies the operations in order through `CanvasElement` aggregates (business rules, ADR-009), including the cascade
     policy (connectors are deleted with the elements they are attached to) and the rule that connectors reference live
     elements of the same board;
  4. upserts the changed elements, sets `revision = revision + 1` and journals the batch (`payload` = operations,
     `result` = element states after the batch) with that revision (unique per board).
- **Revisions** are PostgreSQL `BIGINT`, serialized as decimal strings. One revision per committed batch; rejected batches
  consume none. The `board_canvas_states` row is owned by the Canvas module and created lazily (boards created earlier
  have one at revision 0).
- **Snapshot** (`GET /boards/:id/canvas`): revision + live elements read in one `REPEATABLE READ` transaction, ordered by
  `(order_key, id)`. **Changes** (`GET /boards/:id/operations?afterRevision=&limit=`): journal entries in revision order
  with `hasMore` (replay after reconnecting, Phase 6).
- **Ordering.** Elements are ordered by fractional-index keys (`fractional-indexing`, base-62 strings) with the element id
  as tie-breaker, so the order is deterministic even when two clients pick the same key.
- **Soft deletion.** Deleted elements keep their row with `deleted_at` (restorable; undo in Phase 6b); the snapshot skips
  them.
- **Autosave (web).** `CanvasSync` collects changed element ids from the canvas store, waits for a 500 ms quiet period
  (at most 2 s during continuous editing), diffs the confirmed state against the editor model into the narrowest
  operations (connectors last), and sends one batch at a time (≤ 100 operations, ≤ 1 MB). Failed sends are retried with
  backoff using the **same** operation id; leaving the editor sends what is left; closing the tab with unsaved changes
  asks for confirmation.
- **Database constraints** back the critical invariants: unique `(board_id, operation_id)` and `(board_id, revision)`,
  checks on opacity, size, rotation, version and revision, foreign keys with cascade to `boards`.

## Alternatives

- **Event sourcing** (state rebuilt from the journal): rejected by spec 15; the journal is history, the tables are the
  source of truth.
- **Advisory locks** (`pg_advisory_xact_lock`) instead of the state row lock: equivalent, but the row lock also reads the
  revision being incremented and needs no hashing of UUIDs into lock keys.
- **Redis for idempotency keys:** short-lived; spec 11 requires operation identity to persist independently of Redis.
- **Per-operation revisions:** finer history but more rows and replay steps; spec 15 asks for one revision per batch.

## Consequences

- Commits on one board are serialized; the transaction is short (one lock, a handful of queries), which is adequate for
  interactive editing. Very large batches hold the lock longer — hence the batch limits.
- The journal grows with every batch; retention (Phase 10) must keep operation ids needed for idempotency.
- `BoardOperation` lives in the Canvas module for now (it must be written in the same transaction); the History module
  (Phase 10) reads it.
- Duplicating a board does not copy its content yet: image elements reference assets of the source board, so content
  copying is done together with asset copying (Phase 9, templates).
