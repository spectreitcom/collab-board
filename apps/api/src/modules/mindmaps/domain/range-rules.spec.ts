import { normalizeRange } from './range-rules';

describe('normalizeRange', () => {
  it('keeps the longest contiguous run of members in sibling order', () => {
    expect(normalizeRange(['a', 'b', 'c'], ['a', 'x', 'b', 'c'])).toEqual(['b', 'c']);
  });

  it('follows the current sibling order (a reordered range is still contiguous)', () => {
    expect(normalizeRange(['a', 'b'], ['b', 'a'])).toEqual(['b', 'a']);
  });

  it('is empty when no member is a live child', () => {
    expect(normalizeRange(['a'], [])).toEqual([]);
    expect(normalizeRange(['a'], ['x', 'y'])).toEqual([]);
  });

  it('lets the first run win a tie', () => {
    expect(normalizeRange(['a', 'b', 'c', 'd'], ['a', 'b', 'x', 'c', 'd'])).toEqual(['a', 'b']);
  });

  it('ignores siblings that are not members', () => {
    expect(normalizeRange(['b', 'c'], ['a', 'b', 'c', 'd'])).toEqual(['b', 'c']);
  });
});
