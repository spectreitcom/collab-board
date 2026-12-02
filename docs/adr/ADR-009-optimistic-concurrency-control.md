# ADR-009 – Optimistic Concurrency Control

- **Status:** Accepted — implemented in Phase 5
- **Date:** 2026-12-02

## Context

Several users (and several tabs of one user) edit the same board. Spec 10.13 and 11 require optimistic concurrency per
element: concurrent modifications of the same element must produce an explicit conflict, nobody's change may be silently
overwritten, and changes to independent elements must not block each other even though the board revision moves on.
Locks held while a user drags or types are not an option (they would outlive requests and need a lease protocol).

## Decision

- **Element version.** Every `CanvasElement` has an integer `version` (starts at 1). Each committed change — move, resize,
  property edit, delete, restore, cascade delete — increments it by one inside the aggregate (`CanvasElement.touch`).
- **Expected version.** Every operation on an existing element carries `expectedVersion` (required by the contract;
  creations carry none). The aggregate compares it with the stored version before any change and throws
  `ElementVersionConflictException`; an operation on a deleted element (except `RESTORE_ELEMENT`) throws
  `ElementDeletedException`.
- **Atomic batches.** A batch is applied in one transaction (ADR-010). On any conflict the whole batch is rolled back and the
  API answers `409 VERSION_CONFLICT` (reason `ELEMENT_VERSION_CONFLICT`) with `conflicts: [{ elementId, element }]` — the
  authoritative state of every element whose expected version does not match (or `null` when the element does not exist on
  the board). The error contract is `CanvasConflictResponse` in `@board/contracts`; `DomainException.extensions` carries
  the extra field through `GlobalExceptionFilter`.
- **Board revision is not a precondition.** `baseRevision` is recorded for diagnostics only; a batch is never rejected
  just because the board revision changed (spec 11).
- **Client reconciliation** (`CanvasSync` in the web app): on a conflict the conflicting elements are replaced by the
  server state (removed when deleted), the user is told ("changed by someone else; your change was replaced"), and the
  remaining operations of the batch are re-derived from the new confirmed state and sent again with a new operation id.
  Batches rejected for other reasons (validation, permissions) are reverted locally and reported.
- **Locks are a business rule, not a concurrency mechanism.** A locked element accepts only being unlocked (spec 10.13);
  the client sends an unlock alone and the remaining changes in the next batch.

## Alternatives

- **Last write wins.** Simple, but silently overwrites other users' work — explicitly forbidden by spec 11.
- **Rejecting on board revision mismatch.** Serializes all editing on a board; every concurrent edit would conflict.
- **Field-level merge on the server.** Fewer conflicts for edits to different fields of one element, but merge rules per
  property type are complex and surprising (e.g. width from one user, height from another). Revisit with CRDTs (ADR-016).
- **Pessimistic element locks.** Need leases and cleanup for disconnected clients; poor UX for quick edits.

## Consequences

- Two users editing the same element at the same moment: one wins, the other's change is replaced and they are informed.
  Text is replaced as a whole — character-level merging is out of the MVP (spec 11).
- Every client must keep the last confirmed version of each element; `CanvasSync` keeps the server-confirmed state
  separately from the editor model.
- Connector geometry that only follows attached elements is derived on the client and not sent, so moving an element does
  not bump (and conflict on) its connectors.
