import { describe, expect, it } from 'vitest';

import { exportMarkdown } from './markdown-export.js';
import type { MapPoint, SourceSummary, SourceTopic, TopicSide } from './types.js';

function topic(
  id: string,
  parentId: string | null,
  orderKey: string,
  title: string,
  extra: Partial<SourceTopic> = {},
): SourceTopic {
  return {
    id,
    parentId,
    orderKey,
    side: null as TopicSide | null,
    title,
    note: '',
    markers: [],
    labels: [],
    hyperlink: null,
    image: null,
    style: {},
    summaryId: null,
    floatingPosition: null as MapPoint | null,
    ...extra,
  };
}

const record = <T extends { id: string }>(items: T[]): Record<string, T> =>
  Object.fromEntries(items.map((item) => [item.id, item]));

/**
 * root → A(A1(A1a(A1a1)), A2, Σ Sum over A1–A2), B(B1); floating F(F1).
 */
function fixture() {
  const topics = record([
    topic('root', null, 'a0', 'Central #1', { note: 'Line 1\nLine 2', labels: ['draft'] }),
    topic('A', 'root', 'a0', 'A *bold*', { side: 'RIGHT', hyperlink: 'https://example.com/a' }),
    topic('A1', 'A', 'a0', '1. first'),
    topic('A1a', 'A1', 'a0', 'Deep_one', { note: 'n' }),
    topic('A1a1', 'A1a', 'a0', 'Deeper', { labels: ['x', 'y z'] }),
    topic('A2', 'A', 'a1', 'Second'),
    topic('S', 'A', 'a0', 'Sum', { summaryId: 'sum' }),
    topic('B', 'root', 'a1', 'B', { side: 'LEFT' }),
    topic('B1', 'B', 'a0', 'Hidden child'),
    topic('F', null, 'a0', 'Float', { floatingPosition: { x: 100, y: 50 } }),
    topic('F1', 'F', 'a0', 'Float child'),
  ]);
  const summaries: Record<string, SourceSummary> = {
    sum: { id: 'sum', parentTopicId: 'A', memberIds: ['A1', 'A2'], topicId: 'S' },
  };
  return { topics, summaries };
}

describe('exportMarkdown', () => {
  it('renders headings, lists, notes, labels, links, the summary and the floating section', () => {
    const { topics, summaries } = fixture();
    expect(exportMarkdown({ topics, summaries, rootId: 'root', includeCollapsed: true })).toBe(
      [
        '# Central \\#1 `draft`',
        '> Line 1',
        '> Line 2',
        '',
        '## [A \\*bold\\*](https://example.com/a)',
        '',
        '### 1\\. first',
        '',
        '- Deep\\_one',
        '  > n',
        '  - Deeper `x` `y z`',
        '',
        '### Second',
        '',
        '### Σ Sum',
        '',
        '## B',
        '',
        '### Hidden child',
        '',
        '## Floating topics',
        '',
        '### Float',
        '',
        '- Float child',
        '',
      ].join('\n'),
    );
  });

  it('leaves out descendants (and summaries) of collapsed topics unless they are included', () => {
    const { topics, summaries } = fixture();
    const collapsed = new Set(['A', 'B', 'F']);
    const text = exportMarkdown({
      topics,
      summaries,
      rootId: 'root',
      collapsed,
      includeCollapsed: false,
    });
    expect(text).toBe(
      [
        '# Central \\#1 `draft`',
        '> Line 1',
        '> Line 2',
        '',
        '## [A \\*bold\\*](https://example.com/a)',
        '',
        '## B',
        '',
        '## Floating topics',
        '',
        '### Float',
        '',
      ].join('\n'),
    );
    expect(
      exportMarkdown({ topics, summaries, rootId: 'root', collapsed, includeCollapsed: true }),
    ).toContain('Hidden child');
  });

  it('exports a branch without the floating section', () => {
    const { topics, summaries } = fixture();
    expect(exportMarkdown({ topics, summaries, rootId: 'A1', includeCollapsed: true })).toBe(
      ['# 1\\. first', '', '## Deep\\_one', '> n', '', '### Deeper `x` `y z`', ''].join('\n'),
    );
  });

  it('escapes Markdown in titles and keeps line breaks as <br>', () => {
    const topics = record([topic('root', null, 'a0', '- [x] `a` <b> > c\\d\ne ~f~ +1')]);
    expect(exportMarkdown({ topics, summaries: {}, rootId: 'root', includeCollapsed: true })).toBe(
      '# \\- \\[x\\] \\`a\\` \\<b\\> \\> c\\\\d<br>e \\~f\\~ +1\n',
    );
  });

  it('wraps unusual link targets and fences labels containing backticks', () => {
    const topics = record([
      topic('root', null, 'a0', 'Wiki', {
        hyperlink: 'https://en.wikipedia.org/wiki/Foo_(bar)',
        labels: ['a`b', '`'],
      }),
    ]);
    expect(exportMarkdown({ topics, summaries: {}, rootId: 'root', includeCollapsed: true })).toBe(
      '# [Wiki](<https://en.wikipedia.org/wiki/Foo_(bar)>) ``a`b`` `` ` ``\n',
    );
  });

  it('throws for an unknown root', () => {
    expect(() =>
      exportMarkdown({ topics: {}, summaries: {}, rootId: 'nope', includeCollapsed: true }),
    ).toThrow(/nope/);
  });
});
