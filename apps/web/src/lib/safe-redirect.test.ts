import { describe, expect, it } from 'vitest';

import { safeRedirect } from './safe-redirect';

describe('safeRedirect', () => {
  it('keeps relative paths', () => {
    expect(safeRedirect('/settings/profile?tab=1')).toBe('/settings/profile?tab=1');
  });

  it.each([
    undefined,
    '',
    'https://evil.example',
    '//evil.example',
    '/\\evil.example',
    'dashboard',
    '/a\nb',
  ])('falls back for %j', (target) => {
    expect(safeRedirect(target)).toBe('/dashboard');
  });
});
