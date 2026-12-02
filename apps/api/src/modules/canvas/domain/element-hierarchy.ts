import { type ElementType, MAX_NESTING_DEPTH } from './element-rules';

/*
 * Parent-child rules for groups and frames (spec 10.13, 23 "Groups and Frames"). Elements keep board-space
 * coordinates; `parentId` only records membership. Checked for the final state of a batch, so the order of the
 * operations inside the batch does not matter.
 */

export interface HierarchyNode {
  id: string;
  type: ElementType;
  parentId: string | null;
  deleted: boolean;
}

export type HierarchyViolation =
  /** The parent does not exist on the board or was deleted (reported as a conflict). */
  { kind: 'missing-parent'; parentId: string } | { kind: 'invalid'; message: string };

const CONTAINERS: readonly ElementType[] = ['FRAME', 'GROUP'];

/**
 * Checks `node`'s parent chain. `lookup` must know every ancestor (and may return deleted elements).
 */
export function hierarchyViolation(
  node: HierarchyNode,
  lookup: (id: string) => HierarchyNode | undefined,
): HierarchyViolation | null {
  if (node.parentId === null) return null;
  if (node.type === 'FRAME') return { kind: 'invalid', message: 'Frames cannot be nested' };
  const visited = new Set<string>([node.id]);
  let current: HierarchyNode = node;
  for (let depth = 0; current.parentId !== null; depth++) {
    if (depth >= MAX_NESTING_DEPTH)
      return { kind: 'invalid', message: 'Elements are nested too deeply' };
    if (visited.has(current.parentId))
      return { kind: 'invalid', message: 'Circular parent-child relationships are not allowed' };
    const parent = lookup(current.parentId);
    if (!parent || parent.deleted) return { kind: 'missing-parent', parentId: current.parentId };
    if (!CONTAINERS.includes(parent.type))
      return { kind: 'invalid', message: 'Only groups and frames can contain elements' };
    visited.add(parent.id);
    current = parent;
  }
  return null;
}

/** Ancestor ids `lookup` does not know yet (to be loaded before `hierarchyViolation` runs). */
export function unknownAncestors(
  node: HierarchyNode,
  lookup: (id: string) => HierarchyNode | undefined,
): string[] {
  const visited = new Set<string>([node.id]);
  let parentId = node.parentId;
  while (parentId !== null && !visited.has(parentId) && visited.size <= MAX_NESTING_DEPTH) {
    const parent = lookup(parentId);
    if (!parent) return [parentId];
    visited.add(parentId);
    parentId = parent.parentId;
  }
  return [];
}
