import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';

/**
 * Sibling ordering with fractional order keys (ADR-010): inserting between two neighbours changes only the new or
 * moved topic. Keys compare by UTF-16 code unit (never `localeCompare`); ties are broken by id, so the order is the
 * same on every client and on the server.
 */
export interface OrderedTopic {
  readonly id: string;
  readonly orderKey: string;
}

/** A key strictly between `a` and `b`; `null` means "no neighbour" on that side. */
export function keyBetween(a: string | null, b: string | null): string {
  return generateKeyBetween(a, b);
}

/** `n` ascending keys strictly between `a` and `b`. */
export function keysBetween(a: string | null, b: string | null, n: number): string[] {
  return generateNKeysBetween(a, b, n);
}

export function compareTopicOrder(a: OrderedTopic, b: OrderedTopic): number {
  return compareCodeUnits(a.orderKey, b.orderKey) || compareCodeUnits(a.id, b.id);
}

function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
