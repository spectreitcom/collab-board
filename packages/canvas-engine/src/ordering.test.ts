import { describe, expect, it } from 'vitest';

import {
  compareByOrder,
  compareOrderKeys,
  keyAbove,
  keysAbove,
  MAX_ORDER_KEY_LENGTH,
  rebalanceOrder,
  reorder,
  sortByOrder,
  type Ordered,
} from './index.js';

function apply(items: Ordered[], changes: Map<string, string>): string[] {
  return sortByOrder(items.map((i) => ({ ...i, orderKey: changes.get(i.id) ?? i.orderKey }))).map(
    (i) => i.id,
  );
}

const stack: Ordered[] = [
  { id: 'a', orderKey: 'a0' },
  { id: 'b', orderKey: 'a1' },
  { id: 'c', orderKey: 'a2' },
  { id: 'd', orderKey: 'a3' },
];

describe('comparison', () => {
  it('compares keys by code unit, not locale', () => {
    // localeCompare would put "a" before "Z"; code-unit order puts "Z" (0x5a) first.
    expect(compareOrderKeys('Zz', 'a0')).toBeLessThan(0);
    expect(compareOrderKeys('a0', 'a0')).toBe(0);
  });

  it('breaks ties deterministically by id', () => {
    const items = [
      { id: 'y', orderKey: 'a0' },
      { id: 'x', orderKey: 'a0' },
    ];
    expect(sortByOrder(items).map((i) => i.id)).toEqual(['x', 'y']);
    expect(compareByOrder(items[0]!, items[1]!)).toBeGreaterThan(0);
  });

  it('does not mutate its input', () => {
    const items = [...stack].reverse();
    sortByOrder(items);
    expect(items[0]!.id).toBe('d');
  });
});

describe('keyAbove', () => {
  it('generates a key after the top-most one', () => {
    const key = keyAbove(stack);
    expect(compareOrderKeys(key, 'a3')).toBeGreaterThan(0);
    expect(keyAbove([])).toBe('a0');
  });
});

describe('keysAbove', () => {
  it('generates ascending keys above the top-most item', () => {
    const keys = keysAbove(stack, 3);
    expect(keys).toHaveLength(3);
    expect(compareOrderKeys(keys[0]!, 'a3')).toBeGreaterThan(0);
    expect([...keys].sort(compareOrderKeys)).toEqual(keys);
    expect(keysAbove([], 2)).toEqual(['a0', 'a1']);
  });
});

describe('reorder', () => {
  it('brings the selection to the front, keeping its relative order', () => {
    const changes = reorder(stack, ['b', 'a'], 'front');
    expect(apply(stack, changes)).toEqual(['c', 'd', 'a', 'b']);
    expect([...changes.keys()].sort()).toEqual(['a', 'b']);
  });

  it('sends the selection to the back', () => {
    expect(apply(stack, reorder(stack, ['d'], 'back'))).toEqual(['d', 'a', 'b', 'c']);
  });

  it('moves one step forward and backward past the next unselected item', () => {
    expect(apply(stack, reorder(stack, ['a'], 'forward'))).toEqual(['b', 'a', 'c', 'd']);
    expect(apply(stack, reorder(stack, ['a', 'c'], 'forward'))).toEqual(['b', 'a', 'd', 'c']);
    expect(apply(stack, reorder(stack, ['d'], 'backward'))).toEqual(['a', 'b', 'd', 'c']);
  });

  it('changes nothing when the selection is already in place', () => {
    expect(reorder(stack, ['d'], 'front').size).toBe(0);
    expect(reorder(stack, ['c', 'd'], 'forward').size).toBe(0);
    expect(reorder(stack, ['a'], 'back').size).toBe(0);
    expect(reorder(stack, ['missing'], 'front').size).toBe(0);
  });

  it('rebalances everything when keys collide', () => {
    const tied = [
      { id: 'a', orderKey: 'a0' },
      { id: 'b', orderKey: 'a0' },
      { id: 'c', orderKey: 'a0' },
    ];
    const changes = reorder(tied, ['a'], 'forward');
    expect(apply(tied, changes)).toEqual(['b', 'a', 'c']);
    expect(changes.size).toBe(3);
  });

  it('rebalances when the new key would be too long', () => {
    const long = `a0${'V'.repeat(MAX_ORDER_KEY_LENGTH)}`;
    const items = [
      { id: 'a', orderKey: 'a0' },
      { id: 'b', orderKey: long },
      { id: 'c', orderKey: `${long}V` },
    ];
    // Moving "a" between two adjacent long keys would need an even longer key.
    const changes = reorder(items, ['a'], 'forward');
    expect(apply(items, changes)).toEqual(['b', 'a', 'c']);
    expect(changes.size).toBe(3);
    for (const key of changes.values())
      expect(key.length).toBeLessThanOrEqual(MAX_ORDER_KEY_LENGTH);
  });
});

describe('rebalanceOrder', () => {
  it('assigns short evenly spaced keys in the current order', () => {
    const items = [
      { id: 'b', orderKey: 'a0V' },
      { id: 'a', orderKey: 'a0' },
    ];
    const changes = rebalanceOrder(items);
    expect(apply(items, changes)).toEqual(['a', 'b']);
    expect(changes.get('a')).toBe('a0');
    expect(changes.get('b')).toBe('a1');
  });
});
