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

  describe('newcomers (ruling S12)', () => {
    it('lets a newcomer strictly between two members join before the longest run is taken', () => {
      expect(normalizeRange(['a', 'b', 'c'], ['a', 'n', 'b', 'c'], new Set(['n']))).toEqual([
        'a',
        'n',
        'b',
        'c',
      ]);
    });

    it('joins a newcomer that took the place of a member that left', () => {
      expect(normalizeRange(['a', 'b', 'c', 'd'], ['a', 'p', 'c', 'd'], new Set(['p']))).toEqual([
        'a',
        'p',
        'c',
        'd',
      ]);
    });

    it('never lets a newcomer outside the members join', () => {
      expect(normalizeRange(['a', 'b'], ['n', 'a', 'b', 'm'], new Set(['n', 'm']))).toEqual([
        'a',
        'b',
      ]);
    });

    it('keeps the longest run when a sibling that is not a newcomer sits between members', () => {
      expect(
        normalizeRange(['a', 'b', 'c', 'd'], ['a', 'n', 'x', 'b', 'c', 'd'], new Set(['n'])),
      ).toEqual(['b', 'c', 'd']);
    });
  });
});
