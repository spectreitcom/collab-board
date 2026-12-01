import { HealthCheckResponseSchema } from '@board/contracts';
import { describe, expect, it, vi } from 'vitest';

import { ApiError, createHttpClient } from './index.js';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('createHttpClient', () => {
  it('builds the URL, sends extra headers and validates the response', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ status: 'ok' }));
    const client = createHttpClient({
      baseUrl: 'http://api.test/api/v1/',
      headers: () => ({ Authorization: 'Bearer token-123' }),
      fetch: fetchMock,
    });

    const result = await client.request('GET', '/health/ready', {
      query: { verbose: true, skip: undefined },
      schema: HealthCheckResponseSchema,
    });

    expect(result).toEqual({ status: 'ok' });
    const [input, init] = fetchMock.mock.calls[0]!;
    const href = input instanceof Request ? input.url : input.toString();
    expect(href).toBe('http://api.test/api/v1/health/ready?verbose=true');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer token-123');
  });

  it('normalizes structured API errors', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        jsonResponse(
          { code: 'VERSION_CONFLICT', message: 'Element changed', correlationId: 'c-1' },
          409,
        ),
      );
    const client = createHttpClient({ baseUrl: 'http://api.test', fetch: fetchMock });

    const error = await client.request('POST', 'x', { body: {} }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, code: 'VERSION_CONFLICT', correlationId: 'c-1' });
  });

  it('maps unstructured failures and network errors', async () => {
    const client = createHttpClient({
      baseUrl: 'http://api.test',
      fetch: vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(new Response('oops', { status: 502 }))
        .mockRejectedValueOnce(new TypeError('fetch failed')),
    });

    await expect(client.request('GET', 'a')).rejects.toMatchObject({
      status: 502,
      code: 'UNKNOWN_ERROR',
    });
    await expect(client.request('GET', 'a')).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
    });
  });

  it('rejects responses that break the contract', async () => {
    const client = createHttpClient({
      baseUrl: 'http://api.test',
      fetch: vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ status: 'weird' })),
    });

    await expect(
      client.request('GET', 'health/ready', { schema: HealthCheckResponseSchema }),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('uses the global fetch available at call time when none is injected', async () => {
    const client = createHttpClient({ baseUrl: 'http://api.test' });
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ status: 'ok' }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      await expect(client.request('GET', 'health/live')).resolves.toEqual({ status: 'ok' });
      expect(fetchMock).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
