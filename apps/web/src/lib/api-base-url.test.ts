import { describe, expect, it } from 'vitest';

import { resolveApiBaseUrl } from './api-base-url';

describe('resolveApiBaseUrl', () => {
  it('uses the same origin in the browser', () => {
    expect(resolveApiBaseUrl()).toBe(`${window.location.origin}/api/`);
  });
});
