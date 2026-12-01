import { describe, expect, it, vi } from 'vitest';

import { createHttpClient } from './index.js';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const href = (input: RequestInfo | URL) =>
  input instanceof Request ? input.url : input.toString();

const unauthenticated = () =>
  json({ code: 'UNAUTHENTICATED', message: 'Authentication required' }, 401);

describe('CSRF', () => {
  it('adds the token to state-changing requests only', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(() => Promise.resolve(json({ ok: true })));
    const client = createHttpClient({
      baseUrl: 'http://api.test',
      fetch: fetchMock,
      csrf: { header: 'x-csrf-token', getToken: () => 'tok' },
    });

    await client.request('GET', 'a');
    await client.request('POST', 'b', { body: {} });

    const headersOf = (i: number) => new Headers(fetchMock.mock.calls[i]?.[1]?.headers);
    expect(headersOf(0).has('x-csrf-token')).toBe(false);
    expect(headersOf(1).get('x-csrf-token')).toBe('tok');
  });

  it('forwards extra headers (SSR cookies)', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json({}));
    const client = createHttpClient({
      baseUrl: 'http://api.test',
      fetch: fetchMock,
      headers: () => ({ cookie: 'a=b' }),
    });
    await client.request('GET', 'x');
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('cookie')).toBe('a=b');
  });
});

describe('session refresh', () => {
  it('refreshes once on 401 and retries the request', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(unauthenticated())
      .mockResolvedValueOnce(json({ user: {} }))
      .mockResolvedValueOnce(json({ id: 1 }));
    const client = createHttpClient({
      baseUrl: 'http://api.test',
      fetch: fetchMock,
      refresh: { path: 'v1/auth/refresh' },
    });

    await expect(client.request('GET', 'v1/users/me')).resolves.toEqual({ id: 1 });
    expect(fetchMock.mock.calls.map(([url]) => href(url))).toEqual([
      'http://api.test/v1/users/me',
      'http://api.test/v1/auth/refresh',
      'http://api.test/v1/users/me',
    ]);
  });

  it('shares one refresh between concurrent requests', async () => {
    let refreshCalls = 0;
    const authed = new Set<string>();
    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = href(input);
      if (url.endsWith('/refresh')) {
        refreshCalls += 1;
        authed.add('yes');
        return Promise.resolve(json({}));
      }
      return Promise.resolve(authed.size ? json({ url }) : unauthenticated());
    });
    const client = createHttpClient({
      baseUrl: 'http://api.test',
      fetch: fetchMock,
      refresh: { path: 'v1/auth/refresh' },
    });

    await Promise.all([
      client.request('GET', 'a'),
      client.request('GET', 'b'),
      client.request('GET', 'c'),
    ]);
    expect(refreshCalls).toBe(1);
  });

  it('reports an expired session when refresh fails', async () => {
    const onExpired = vi.fn();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(() => Promise.resolve(unauthenticated()));
    const client = createHttpClient({
      baseUrl: 'http://api.test',
      fetch: fetchMock,
      refresh: { path: 'v1/auth/refresh', onExpired },
    });

    await expect(client.request('GET', 'v1/users/me')).rejects.toMatchObject({ status: 401 });
    expect(onExpired).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not refresh on domain authentication errors such as wrong credentials', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        json({ code: 'UNAUTHENTICATED', reason: 'INVALID_CREDENTIALS', message: 'x' }, 401),
      );
    const client = createHttpClient({
      baseUrl: 'http://api.test',
      fetch: fetchMock,
      refresh: { path: 'v1/auth/refresh' },
    });

    await expect(client.request('POST', 'v1/auth/login', { body: {} })).rejects.toMatchObject({
      reason: 'INVALID_CREDENTIALS',
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('treats REFRESH_TOKEN_ROTATED as a successful refresh by another request', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(unauthenticated())
      .mockResolvedValueOnce(
        json({ code: 'UNAUTHENTICATED', reason: 'REFRESH_TOKEN_ROTATED', message: 'x' }, 401),
      )
      .mockResolvedValueOnce(json({ ok: true }));
    const client = createHttpClient({
      baseUrl: 'http://api.test',
      fetch: fetchMock,
      refresh: { path: 'v1/auth/refresh' },
    });
    await expect(client.request('GET', 'x')).resolves.toEqual({ ok: true });
  });
});
