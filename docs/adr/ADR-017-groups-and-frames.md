# ADR-017 – Groups and Frames as Parent Relationships

- **Status:** Accepted — Phase 7
- **Date:** 2026-12-02

## Context

Spec 10.1 and 23 require groups and frames (grouping, ungrouping, moving a whole group, frames with titles and
frame-based exports). Spec 10.13 says grouping is represented through parent relationships and group operations,
elements use board-space coordinates (MVP), circular parent-child relationships are forbidden, multi-element operations
are atomic, and deleting a parent must follow an explicit cascade or detach policy. Spec 10.10/11 list
`GROUP_ELEMENTS` / `UNGROUP_ELEMENTS` operation types; the operation contract carries one element per operation, each
with its own `expectedVersion`.

## Decision

- **Two container element types.** `GROUP` (no own properties; its box is the bounds of its members, derived by the
  editor like connector geometry) and `FRAME` (title, background colour; a real area that is resized independently of
  its members). Members reference the container through `parentId`; every element keeps board-space coordinates.
- **Hierarchy rules** (domain `hierarchyViolation`, checked for the final state of every batch): the parent is a live
  `GROUP` or `FRAME` of the same board, frames are always top-level, no cycles, nesting depth ≤ 16. A missing or
  deleted parent is reported as a version conflict (with the authoritative state), invalid structures as
  `INVALID_PARENT` (422).
- **Grouping is an ordinary atomic batch**, not a dedicated operation type: `CREATE_ELEMENT` (the group) plus
  `UPDATE_ELEMENT { parentId }` for each member; ungrouping is `DELETE_ELEMENT` (the group) plus `UPDATE_ELEMENT
{ parentId: <group's parent> }`. Every member keeps per-element optimistic concurrency (ADR-009), and undo/redo,
  idempotency and the journal need nothing new. `GROUP_ELEMENTS` / `UNGROUP_ELEMENTS` stay reserved in the enum.
- **Cascade policy:** deleting a group or frame deletes its members (recursively, locked members too) and the
  connectors attached to any deleted element — unless the same batch moves them out (ungrouping). The server applies
  the cascade itself and returns every affected element; locked elements can only be deleted this way, never on their
  own. The editor applies the same policy locally and does not send the deletions the server derives.
- **Frame membership** is decided by the editor: top-level items (elements outside groups, and outermost groups) whose
  centre lies in a frame become its members when they are created, moved or pasted there, or when a frame is created or
  resized around them; members dragged out leave it. Moving a frame moves its members.
- **Rendering:** frames are drawn below all other elements (each layer in order-key order), groups are not drawn —
  their members are hit and drawn themselves.

## Alternatives

- **Dedicated `GROUP_ELEMENTS` operation with a member list:** one operation would have to carry the expected versions
  of many elements, breaking the one-element-per-operation contract and the conflict reporting built on it.
- **Group-local coordinates (members relative to the group):** simpler group transforms, but every reader of element
  geometry (hit testing, connectors, culling, export, server validation) would need the parent chain; spec 10.13 asks
  for board-space coordinates in the MVP.
- **Detach policy on delete (members become top-level):** surprising for frames and groups alike; kept for ungrouping,
  which is explicit.

## Consequences

- Group resize and rotation are not offered yet ("advanced nested transformations can be implemented after the initial
  editor is stable", spec 23); groups move, align and distribute as a whole.
- A concurrent edit can leave a group with a single member or without members (e.g. another user moved them out);
  the editor deletes groups it empties itself, others stay until deleted.
- Frames do not clip their contents.
