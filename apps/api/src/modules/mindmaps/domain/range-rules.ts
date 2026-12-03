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

/**
 * The range rule: a boundary or summary covers a contiguous run of siblings. Returns the longest contiguous run of
 * `memberIds` in `orderedLiveChildIds` (the parent's live ordinary children in sibling order), in sibling order; the
 * first run wins a tie. Empty when no member is a live child.
 */
export function normalizeRange(
  memberIds: readonly string[],
  orderedLiveChildIds: readonly string[],
): string[] {
  const members = new Set(memberIds);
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
