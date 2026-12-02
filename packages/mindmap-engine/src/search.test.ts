import { describe, expect, it } from 'vitest';

import { type SearchableTopic, searchTopics } from './search.js';

function topic(
  id: string,
  parentId: string | null,
  orderKey: string,
  title: string,
  extra: Partial<Pick<SearchableTopic, 'note' | 'labels'>> = {},
): SearchableTopic {
  return { id, parentId, orderKey, title, note: '', labels: [], ...extra };
}

// root → A(A1, A2), B; F is floating. Listed out of order on purpose.
const topics: SearchableTopic[] = [
  topic('B', 'root', 'a1', 'Beta zebra'),
  topic('A2', 'A', 'a1', 'Second'),
  topic('root', null, 'a0', 'Zoo'),
  topic('A1', 'A', 'a0', 'Żółw'),
  topic('A', 'root', 'a0', 'Alpha', { note: 'Notes about zebras' }),
  topic('F', null, 'a5', 'Floating', { labels: ['urgent', 'Zebra crossing'] }),
];

describe('searchTopics', () => {
  it('returns [] for an empty or blank query', () => {
    expect(searchTopics(topics, '')).toEqual([]);
    expect(searchTopics(topics, '   ')).toEqual([]);
  });

  it('matches title, note and labels case-insensitively, in document order', () => {
    expect(searchTopics(topics, 'ZEBRA')).toEqual(['A', 'B', 'F']);
  });

  it('is diacritic-insensitive, including ł', () => {
    expect(searchTopics(topics, 'zolw')).toEqual(['A1']);
    expect(searchTopics(topics, 'ŻÓŁW')).toEqual(['A1']);
    expect(searchTopics(topics, 'ł')).toEqual(searchTopics(topics, 'l'));
    expect(searchTopics(topics, 'ł')).toContain('A1');
  });

  it('walks the tree depth-first by order, then the floating topics', () => {
    expect(searchTopics(topics, 'o')).toEqual(['root', 'A', 'A1', 'A2', 'F']);
  });

  it('finds nothing when nothing matches', () => {
    expect(searchTopics(topics, 'xyz')).toEqual([]);
  });
});
