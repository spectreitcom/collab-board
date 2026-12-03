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

  describe('newcomers that wrap a member (ruling S12b)', () => {
    const parents: Record<string, string> = { a: 'p', c: 'q' };
    const parentOf = (topicId: string): string | undefined => parents[topicId];

    it('puts a newcomer that is now the parent of the first or last member in its place', () => {
      expect(
        normalizeRange(['a', 'b', 'c'], ['p', 'b', 'c'], new Set(['p']), { parentOf }),
      ).toEqual(['p', 'b', 'c']);
      expect(
        normalizeRange(['a', 'b', 'c'], ['a', 'b', 'q'], new Set(['q']), { parentOf }),
      ).toEqual(['a', 'b', 'q']);
    });

    it('keeps a one-member range over the newcomer that wrapped its member', () => {
      expect(normalizeRange(['a'], ['x', 'p', 'y'], new Set(['p']), { parentOf })).toEqual(['p']);
    });

    it('lets only newcomers wrap: a sibling that was a child already does not join', () => {
      expect(normalizeRange(['a', 'b'], ['p', 'b'], new Set(), { parentOf })).toEqual(['b']);
    });

    it('does not let a newcomer join that is not the parent of a member', () => {
      expect(normalizeRange(['b'], ['p', 'b'], new Set(['p']), { parentOf })).toEqual(['b']);
    });
  });

  describe('newcomers that replace a member that left (ruling S12c)', () => {
    const before: Record<string, string> = { a: 'p', c: 'q' };
    const parentBefore = (topicId: string): string | undefined => before[topicId];

    it('puts a newcomer whose parent was a member that is gone in its place (unwrap)', () => {
      expect(
        normalizeRange(['p', 'b', 'c'], ['a', 'b', 'c'], new Set(['a']), { parentBefore }),
      ).toEqual(['a', 'b', 'c']);
      expect(
        normalizeRange(['a', 'b', 'q'], ['a', 'b', 'c'], new Set(['c']), { parentBefore }),
      ).toEqual(['a', 'b', 'c']);
      expect(normalizeRange(['p'], ['x', 'a'], new Set(['a']), { parentBefore })).toEqual(['a']);
    });

    it('also counts the members before the operation', () => {
      expect(
        normalizeRange(['b', 'c'], ['a', 'b', 'c'], new Set(['a']), {
          parentBefore,
          membersBefore: ['p', 'b', 'c'],
        }),
      ).toEqual(['a', 'b', 'c']);
    });

    it('does not join while the former parent is still a child of the range parent', () => {
      expect(normalizeRange(['p', 'b'], ['a', 'p', 'b'], new Set(['a']), { parentBefore })).toEqual(
        ['p', 'b'],
      );
    });

    it('lets only newcomers replace a member', () => {
      expect(normalizeRange(['p', 'b'], ['a', 'b'], new Set(), { parentBefore })).toEqual(['b']);
    });
  });
});
