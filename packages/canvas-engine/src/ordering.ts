import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';

/**
 * Element ordering with fractional order keys (decision D4): inserting between two neighbours changes only the
 * moved element. Keys compare by UTF-16 code unit (never `localeCompare`); ties are broken by id, so ordering is
 * deterministic on every client and on the server.
 */
export interface Ordered {
  readonly id: string;
  readonly orderKey: string;
}

export type ReorderAction = 'front' | 'back' | 'forward' | 'backward';

/** Keys longer than this trigger a rebalance of the whole board. */
export const MAX_ORDER_KEY_LENGTH = 32;

export function compareOrderKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function compareByOrder(a: Ordered, b: Ordered): number {
  return compareOrderKeys(a.orderKey, b.orderKey) || compareOrderKeys(a.id, b.id);
}

/** Bottom-to-top copy; does not mutate the input. */
export function sortByOrder<T extends Ordered>(items: readonly T[]): T[] {
  return [...items].sort(compareByOrder);
}

/** Key for a new element placed above every existing one. */
export function keyAbove(items: readonly Ordered[]): string {
  return generateKeyBetween(topKey(items), null);
}

/** `count` ascending keys above every existing item (e.g. for duplicated elements). */
export function keysAbove(items: readonly Ordered[], count: number): string[] {
  return generateNKeysBetween(topKey(items), null, count);
}

/** Fresh, evenly spaced keys for all items in their current order (returns every item). */
export function rebalanceOrder(items: readonly Ordered[]): Map<string, string> {
  return assignAll(sortByOrder(items));
}

/**
 * Moves the selected items and returns their new keys (only changed items, unless a rebalance was needed — then
 * every item). Selected items keep their relative order.
 */
export function reorder(
  items: readonly Ordered[],
  selectedIds: readonly string[],
  action: ReorderAction,
): Map<string, string> {
  const sorted = sortByOrder(items);
  const selected = new Set(selectedIds);
  if (!sorted.some((i) => selected.has(i.id))) return new Map();

  const final = arrange(sorted, selected, action);
  if (final.every((item, index) => item === sorted[index])) return new Map();

  try {
    const changes = assignSelected(final, selected);
    for (const key of changes.values()) {
      if (key.length > MAX_ORDER_KEY_LENGTH) return assignAll(final);
    }
    return changes;
  } catch {
    // Duplicate or invalid neighbour keys — start over with fresh keys.
    return assignAll(final);
  }
}

function arrange<T extends Ordered>(
  sorted: T[],
  selected: Set<string>,
  action: ReorderAction,
): T[] {
  const isSelected = (item: T) => selected.has(item.id);
  switch (action) {
    case 'front':
      return [...sorted.filter((i) => !isSelected(i)), ...sorted.filter(isSelected)];
    case 'back':
      return [...sorted.filter(isSelected), ...sorted.filter((i) => !isSelected(i))];
    case 'forward': {
      const arr = [...sorted];
      for (let i = arr.length - 2; i >= 0; i--) {
        if (isSelected(arr[i]!) && !isSelected(arr[i + 1]!)) swap(arr, i, i + 1);
      }
      return arr;
    }
    case 'backward': {
      const arr = [...sorted];
      for (let i = 1; i < arr.length; i++) {
        if (isSelected(arr[i]!) && !isSelected(arr[i - 1]!)) swap(arr, i, i - 1);
      }
      return arr;
    }
  }
}

/** Unselected items keep their keys; each run of selected items gets keys between its unselected neighbours. */
function assignSelected(final: readonly Ordered[], selected: Set<string>): Map<string, string> {
  const changes = new Map<string, string>();
  let i = 0;
  while (i < final.length) {
    if (!selected.has(final[i]!.id)) {
      i++;
      continue;
    }
    const start = i;
    while (i < final.length && selected.has(final[i]!.id)) i++;
    const lower = start > 0 ? final[start - 1]!.orderKey : null;
    const upper = i < final.length ? final[i]!.orderKey : null;
    const keys = generateNKeysBetween(lower, upper, i - start);
    keys.forEach((key, k) => changes.set(final[start + k]!.id, key));
  }
  return changes;
}

function assignAll(final: readonly Ordered[]): Map<string, string> {
  const keys = generateNKeysBetween(null, null, final.length);
  return new Map(final.map((item, index) => [item.id, keys[index]!]));
}

function swap<T>(arr: T[], i: number, j: number): void {
  const tmp = arr[i]!;
  arr[i] = arr[j]!;
  arr[j] = tmp;
}

function topKey(items: readonly Ordered[]): string | null {
  let top: string | null = null;
  for (const item of items) if (top === null || item.orderKey > top) top = item.orderKey;
  return top;
}
