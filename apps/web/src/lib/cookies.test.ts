import { describe, expect, it } from 'vitest';

import { parseCookies } from './cookies';

describe('parseCookies', () => {
  it('parses and decodes values', () => {
    const cookies = parseCookies('a=1; board_rt=abc.def%3D; empty=');
    expect(cookies.get('a')).toBe('1');
    expect(cookies.get('board_rt')).toBe('abc.def=');
    expect(cookies.get('empty')).toBe('');
  });
});
