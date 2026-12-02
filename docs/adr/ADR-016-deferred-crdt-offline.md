# ADR-016 – Deferred CRDT and Offline-First Support

- **Status:** Accepted (deferral) — Phase 6
- **Date:** 2026-12-02

## Context

Spec 11 keeps character-level collaborative text editing and offline-first editing out of the MVP and allows Yjs (or
another CRDT) later, as long as PostgreSQL and CRDT documents never become independent sources of truth.

## Decision

- No CRDT in the MVP. Elements are the unit of concurrency (ADR-009); text properties are replaced as a whole.
- Short disconnections are handled by the server-authoritative protocol (ADR-007): local changes stay in the editor and
  are re-sent with their original operation ids after reconnecting; conflicts resolve to the committed version.
- Changes are not persisted in the browser: closing the tab while offline loses unsent changes (the editor asks for
  confirmation before closing with unsaved changes).

## Alternatives

- **Yjs documents per board** with PostgreSQL as the persistence layer of the CRDT: real offline editing and text
  merging, but a second state model, migration of every element type, and snapshot compaction — disproportionate for
  the MVP.
- **Operational transformation for text:** complex and only solves text.

## Consequences

- Two users typing into the same sticky note at the same time: one version wins; the other user is informed.
- Revisit when concurrent text editing or real offline use becomes a requirement: introduce a CRDT for text properties
  only, with the CRDT state stored in PostgreSQL as the single source of truth for that property.
