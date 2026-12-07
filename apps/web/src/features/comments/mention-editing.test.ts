import { describe, expect, it } from 'vitest';

import {
  applyDisplayEdit,
  bodyCaret,
  displayCaret,
  mentionQuery,
  toDisplay,
} from './mention-editing';

const ANA = '11111111-1111-4111-8111-111111111111';
const BOB = '22222222-2222-4222-8222-222222222222';
const names = new Map([
  [ANA, 'Ana Lee'],
  [BOB, 'Bob'],
]);

describe('toDisplay', () => {
  it('shows mention tokens as @names and unknown users as @unknown', () => {
    const body = `hi <@${ANA}> and <@${BOB}>, <@33333333-3333-4333-8333-333333333333>`;
    expect(toDisplay(body, names).text).toBe('hi @Ana Lee and @Bob, @unknown');
  });
});

describe('applyDisplayEdit', () => {
  const body = `hi <@${ANA}> ok`;

  it('applies plain typing outside mentions', () => {
    expect(applyDisplayEdit(body, names, 'hi @Ana Lee ok!')).toBe(`hi <@${ANA}> ok!`);
    expect(applyDisplayEdit(body, names, 'oh hi @Ana Lee ok')).toBe(`oh hi <@${ANA}> ok`);
  });

  it('removes a mention as a whole when an edit touches it', () => {
    // Backspace at the end of the mention.
    expect(applyDisplayEdit(body, names, 'hi @Ana Le ok')).toBe('hi  ok');
    // Typing inside the mention.
    expect(applyDisplayEdit(body, names, 'hi @AnXa Lee ok')).toBe('hi X ok');
  });

  it('keeps the mention when typing right before or after it', () => {
    expect(applyDisplayEdit(body, names, 'hi x@Ana Lee ok')).toBe(`hi x<@${ANA}> ok`);
    expect(applyDisplayEdit(body, names, 'hi @Ana Leex ok')).toBe(`hi <@${ANA}>x ok`);
  });
});

describe('carets', () => {
  const body = `a <@${BOB}> b`;

  it('maps between display and body offsets around mentions', () => {
    // display: 'a @Bob b'
    expect(bodyCaret(body, names, 2)).toBe(2);
    expect(bodyCaret(body, names, 6)).toBe(2 + `<@${BOB}>`.length);
    expect(bodyCaret(body, names, 4)).toBe(2 + `<@${BOB}>`.length);
    expect(displayCaret(body, names, 2 + `<@${BOB}>`.length + 1)).toBe(7);
  });
});

describe('mentionQuery', () => {
  it('finds the @query before the caret', () => {
    expect(mentionQuery('hello @an', 9, [])).toBe('an');
    expect(mentionQuery('@', 1, [])).toBe('');
    expect(mentionQuery('mail@x', 6, [])).toBeNull();
    expect(mentionQuery('hello', 5, [])).toBeNull();
  });

  it('ignores a displayed mention under the caret', () => {
    const { text, spans } = toDisplay(`<@${BOB}>`, names);
    expect(mentionQuery(text, text.length, spans)).toBeNull();
  });
});

describe('applyDisplayEdit with the caret', () => {
  it('uses the caret to tell which of two equal characters was edited', () => {
    const body = `<@${BOB}>b`;
    // '@Bobb' -> '@Bob': deleting the plain 'b' (caret 4) keeps the mention, deleting inside it (caret 3) does not.
    expect(applyDisplayEdit(body, names, '@Bob', 4)).toBe(`<@${BOB}>`);
    expect(applyDisplayEdit(body, names, '@Bob', 3)).toBe('b');
  });
});
