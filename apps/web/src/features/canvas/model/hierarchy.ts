import { type CanvasElement, isContainerType, MAX_NESTING_DEPTH } from '@board/contracts';
import { boundingRect, type Rect, rectContainsPoint, unionRects } from '@board/canvas-engine';

import { toBox } from './element-model';

/*
 * Groups and frames (spec 23 "Groups and Frames", ADR-017). Every element keeps board-space coordinates; `parentId`
 * only records membership. A group's box is derived from its members; a frame is a real area whose members move
 * with it. Frames are always top-level; groups may be nested and may sit inside a frame.
 */

export type ElementMap = Readonly<Record<string, CanvasElement>>;

/** Direct members of each container, in no particular order. */
export function childrenIndex(elements: ElementMap): Map<string, string[]> {
  const index = new Map<string, string[]>();
  for (const element of Object.values(elements)) {
    if (element.parentId === null || !elements[element.parentId]) continue;
    const list = index.get(element.parentId);
    if (list) list.push(element.id);
    else index.set(element.parentId, [element.id]);
  }
  return index;
}

/** `ids` and all their (transitive) members. */
export function withDescendants(
  elements: ElementMap,
  ids: Iterable<string>,
  index = childrenIndex(elements),
): Set<string> {
  const result = new Set<string>();
  const stack = [...ids];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (result.has(id) || !elements[id]) continue;
    result.add(id);
    for (const child of index.get(id) ?? []) stack.push(child);
  }
  return result;
}

/** Ancestors from the direct parent outwards (cycles and dangling parents end the chain). */
export function ancestorsOf(elements: ElementMap, id: string): CanvasElement[] {
  const chain: CanvasElement[] = [];
  const seen = new Set([id]);
  let parentId = elements[id]?.parentId ?? null;
  while (parentId !== null && !seen.has(parentId) && chain.length < MAX_NESTING_DEPTH) {
    const parent = elements[parentId];
    if (!parent) break;
    chain.push(parent);
    seen.add(parentId);
    parentId = parent.parentId;
  }
  return chain;
}

/** Locked itself, or inside a locked group or frame: normal editing leaves it alone. */
export function isEffectivelyLocked(elements: ElementMap, id: string): boolean {
  const element = elements[id];
  if (!element) return false;
  return element.locked || ancestorsOf(elements, id).some((a) => a.locked && a.type === 'GROUP');
}

/** Group ancestors of `id`, outermost first, followed by `id` itself (frames are not part of the chain). */
function groupChain(elements: ElementMap, id: string): string[] {
  const groups: string[] = [];
  for (const ancestor of ancestorsOf(elements, id)) {
    if (ancestor.type !== 'GROUP') break;
    groups.unshift(ancestor.id);
  }
  return [...groups, id];
}

/** The element or one of its groups is selected. */
export function isWithinSelection(
  elements: ElementMap,
  id: string,
  selectedIds: readonly string[],
): boolean {
  const selected = new Set(selectedIds);
  return groupChain(elements, id).some((item) => selected.has(item));
}

/**
 * What a double click on element `id` selects: the outermost group around it; when that group (or a deeper level) is
 * already selected, the next level inside it ("double-click to select inside a group").
 */
export function selectionTarget(
  elements: ElementMap,
  id: string,
  selectedIds: readonly string[],
): string {
  const chain = groupChain(elements, id);
  const selected = new Set(selectedIds);
  for (let i = chain.length - 1; i >= 0; i--) {
    if (selected.has(chain[i]!)) return chain[Math.min(i + 1, chain.length - 1)]!;
  }
  return chain[0]!;
}

/** Drops ids whose group or frame is in the set too (they move with it anyway). Keeps the order. */
export function selectionRoots(elements: ElementMap, ids: readonly string[]): string[] {
  const set = new Set(ids);
  return [...set].filter((id) => !ancestorsOf(elements, id).some((a) => set.has(a.id)));
}

/** The outermost group around `id`, or `id` itself (marquee selection selects whole groups). */
export function outermostGroup(elements: ElementMap, id: string): string {
  return groupChain(elements, id)[0]!;
}

/** Bounds of a group's members (recursively), or null for an empty group. */
export function groupBounds(
  elements: ElementMap,
  groupId: string,
  index = childrenIndex(elements),
): Rect | null {
  const rects: Rect[] = [];
  for (const id of withDescendants(elements, [groupId], index)) {
    const element = elements[id]!;
    if (id === groupId || element.type === 'GROUP') continue;
    rects.push(boundingRect(toBox(element)));
  }
  return unionRects(rects);
}

/** Frames, bottom to top. */
function framesOf(elements: ElementMap, order: readonly string[]): CanvasElement[] {
  return order.map((id) => elements[id]!).filter((e) => e?.type === 'FRAME');
}

/** The top-most frame containing the centre of `rect` (frames never contain frames), or null. */
export function frameAt(
  elements: ElementMap,
  order: readonly string[],
  rect: Rect,
  excludeIds: ReadonlySet<string> = new Set(),
): string | null {
  const centre = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  const frames = framesOf(elements, order);
  for (let i = frames.length - 1; i >= 0; i--) {
    const frame = frames[i]!;
    if (excludeIds.has(frame.id) || !frame.visible) continue;
    if (rectContainsPoint(boundingRect(toBox(frame)), centre)) return frame.id;
  }
  return null;
}

/** The box an element occupies for frame membership (groups: their members' bounds). */
export function occupiedRect(elements: ElementMap, id: string): Rect | null {
  const element = elements[id];
  if (!element) return null;
  if (element.type === 'GROUP') return groupBounds(elements, id);
  return boundingRect(toBox(element));
}

/**
 * New `parentId` for top-level items (elements outside groups, and outermost groups) after they moved or a frame
 * changed: the frame under their centre, or none. Group members keep their group. Returns only changes.
 */
export function frameMembership(
  elements: ElementMap,
  order: readonly string[],
  ids: Iterable<string>,
): Map<string, string | null> {
  const changes = new Map<string, string | null>();
  for (const id of ids) {
    const element = elements[id];
    if (!element || element.type === 'FRAME') continue;
    const parent = element.parentId ? elements[element.parentId] : undefined;
    if (parent?.type === 'GROUP') continue;
    const rect = occupiedRect(elements, id);
    if (!rect) continue;
    const frameId = frameAt(elements, order, rect);
    if (frameId !== element.parentId) changes.set(id, frameId);
  }
  return changes;
}

/** Render order: frames below everything else (each part in order-key order), so frame contents stay visible. */
export function layeredOrder(elements: ElementMap, order: readonly string[]): string[] {
  const frames: string[] = [];
  const rest: string[] = [];
  for (const id of order) (elements[id]?.type === 'FRAME' ? frames : rest).push(id);
  return [...frames, ...rest];
}

/**
 * `ids` with their members, plus groups that would be left without members once these are removed (deleting the
 * last members of a group deletes the group too).
 */
export function removalSet(elements: ElementMap, ids: Iterable<string>): Set<string> {
  const index = childrenIndex(elements);
  const removed = withDescendants(elements, ids, index);
  let found = true;
  while (found) {
    found = false;
    for (const id of [...removed]) {
      const parentId = elements[id]?.parentId;
      const parent = parentId ? elements[parentId] : undefined;
      if (parent?.type !== 'GROUP' || removed.has(parent.id)) continue;
      if ((index.get(parent.id) ?? []).every((child) => removed.has(child))) {
        removed.add(parent.id);
        found = true;
      }
    }
  }
  return removed;
}

/** Containers without any remaining member (groups only — empty frames are fine). */
export function emptyGroups(elements: ElementMap, candidates: Iterable<string>): string[] {
  const index = childrenIndex(elements);
  return [...new Set(candidates)].filter(
    (id) => elements[id]?.type === 'GROUP' && (index.get(id)?.length ?? 0) === 0,
  );
}

export { isContainerType };
