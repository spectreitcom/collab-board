/** Code-unit order, as the clients sort order keys (never locale-aware). */
function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Sibling order: `(orderKey, id)`, compared by code units. */
export function compareSiblings(
  a: { orderKey: string; id: string },
  b: { orderKey: string; id: string },
): number {
  return compareCodeUnits(a.orderKey, b.orderKey) || compareCodeUnits(a.id, b.id);
}

/** What `normalizeRange` needs to know about the topics that moved (rulings S12b, S12c). */
export interface RangeMoves {
  /** The current parent of a live topic (`undefined` when unknown or deleted). */
  parentOf?: (topicId: string) => string | null | undefined;
  /** The parent of a topic before the operation (`undefined` when it was absent or deleted). */
  parentBefore?: (topicId: string) => string | null | undefined;
  /** The range's members before the operation, when they may differ from `memberIds`. */
  membersBefore?: readonly string[];
}

/**
 * The range rule: a boundary or summary covers a contiguous run of siblings. `orderedLiveChildIds` are the parent's
 * live ordinary children in sibling order; `newcomers` are the children that became children of the parent in the
 * operation (added, moved in from another parent or from floating, restored). Ruling S12: a newcomer strictly between
 * two members (the first and the last member in sibling order) joins the members first; then the longest contiguous
 * run of members is kept, in sibling order, the first run winning a tie. Siblings that were children already (a
 * reorder) never join. Empty when no member is a live child. The web client mirrors this function exactly.
 *
 * Before that, a newcomer takes the place of a member it replaces (insert parent and its undo are exact inverses):
 * S12b – it is now the parent of a member (it wrapped the member); S12c – its parent before the operation was a member
 * (before or now) that is no longer a child of the range parent (the wrapper was deleted or moved away: unwrap).
 */
export function normalizeRange(
  memberIds: readonly string[],
  orderedLiveChildIds: readonly string[],
  newcomers: ReadonlySet<string> = new Set(),
  {
    parentOf = () => undefined,
    parentBefore = () => undefined,
    membersBefore = [],
  }: RangeMoves = {},
): string[] {
  const members = new Set(memberIds);
  const children = new Set(orderedLiveChildIds);
  // S12b: wrapped a member. S12c: was the child of a member that has left the range parent.
  const wrappers = new Set([...members].map(parentOf));
  const left = new Set([...memberIds, ...membersBefore].filter((id) => !children.has(id)));
  for (const id of orderedLiveChildIds) {
    if (!newcomers.has(id)) continue;
    const parentBeforeId = parentBefore(id);
    if (wrappers.has(id) || (typeof parentBeforeId === 'string' && left.has(parentBeforeId)))
      members.add(id);
  }
  const first = orderedLiveChildIds.findIndex((id) => members.has(id));
  const last = orderedLiveChildIds.findLastIndex((id) => members.has(id));
  for (let i = first + 1; i < last; i++) {
    const id = orderedLiveChildIds[i]!;
    if (newcomers.has(id)) members.add(id);
  }
  let best: string[] = [];
  let run: string[] = [];
  for (const id of orderedLiveChildIds) {
    if (members.has(id)) {
      run.push(id);
      continue;
    }
    if (run.length > best.length) best = run;
    run = [];
  }
  return run.length > best.length ? run : best;
}

export function sameMembers(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}
