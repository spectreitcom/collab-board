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
    expect(searchTopics(topics, '', 'root')).toEqual([]);
    expect(searchTopics(topics, '   ', 'root')).toEqual([]);
  });

  it('matches title, note and labels case-insensitively, in document order', () => {
    expect(searchTopics(topics, 'ZEBRA', 'root')).toEqual(['A', 'B', 'F']);
  });

  it('is diacritic-insensitive, including ł', () => {
    expect(searchTopics(topics, 'zolw', 'root')).toEqual(['A1']);
    expect(searchTopics(topics, 'ŻÓŁW', 'root')).toEqual(['A1']);
    expect(searchTopics(topics, 'ł', 'root')).toEqual(searchTopics(topics, 'l', 'root'));
    expect(searchTopics(topics, 'ł', 'root')).toContain('A1');
  });

  it('walks the root’s tree depth-first by order, then the floating topics by order', () => {
    expect(searchTopics(topics, 'o', 'root')).toEqual(['root', 'A', 'A1', 'A2', 'F']);
  });

  it('lists the root’s tree first, even when a floating topic sorts before the root', () => {
    const early = [...topics, topic('E', null, 'Zz', 'Zoology'), topic('G', null, 'a2', 'Zoom')];
    // E's key 'Zz' sorts before the root's 'a0'.
    expect(searchTopics(early, 'zoo', 'root')).toEqual(['root', 'E', 'G']);
  });

  it('finds nothing when nothing matches', () => {
    expect(searchTopics(topics, 'xyz', 'root')).toEqual([]);
  });
});
