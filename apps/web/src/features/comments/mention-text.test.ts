import { describe, expect, it } from 'vitest';

import { insertMention, renderMentions } from './mention-text';

const ID = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const OTHER = '1b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';

describe('renderMentions', () => {
  it('splits text and mention tokens', () => {
    expect(renderMentions(`hi <@${ID}>, ok`, [{ id: ID, displayName: 'Ann' }])).toEqual([
      { text: 'hi ' },
      { userId: ID, displayName: 'Ann' },
      { text: ', ok' },
    ]);
  });
  it('renders unknown tokens as @unknown', () => {
    expect(renderMentions(`<@${OTHER}>`, [])).toEqual([{ userId: OTHER, displayName: 'unknown' }]);
  });
  it('returns plain text and empty bodies', () => {
    expect(renderMentions('plain', [])).toEqual([{ text: 'plain' }]);
    expect(renderMentions('', [])).toEqual([]);
  });
});

describe('insertMention', () => {
  const user = { id: ID, displayName: 'Ann' };
  it('replaces the @query before the caret', () => {
    const body = 'hello @an there';
    const result = insertMention(body, 9, user);
    expect(result.body).toBe(`hello <@${ID}>  there`);
    expect(result.caret).toBe(`hello <@${ID}> `.length);
  });
  it('works at the start and with a bare @', () => {
    expect(insertMention('@', 1, user)).toEqual({ body: `<@${ID}> `, caret: `<@${ID}> `.length });
  });
  it('does nothing without an @query before the caret', () => {
    expect(insertMention('hello', 5, user)).toEqual({ body: 'hello', caret: 5 });
  });
});
