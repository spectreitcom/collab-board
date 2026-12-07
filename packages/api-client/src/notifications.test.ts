import { describe, expect, it, vi } from 'vitest';

import { createHttpClient, createNotificationsApi } from './index.js';

const ID = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';

const urlOf = (input: unknown): string => (input instanceof URL ? input.href : String(input));

function setup(body: unknown, status = 200) {
  const fetchMock = vi.fn<typeof fetch>().mockImplementation(() =>
    Promise.resolve(
      status === 204
        ? new Response(null, { status })
        : new Response(JSON.stringify(body), {
            status,
            headers: { 'Content-Type': 'application/json' },
          }),
    ),
  );
  const api = createNotificationsApi(
    createHttpClient({ baseUrl: 'http://api.test', fetch: fetchMock }),
  );
  const call = (): { url: string; method: string | undefined } => {
    const [input, init] = fetchMock.mock.calls[0] ?? [];
    return { url: urlOf(input), method: init?.method };
  };
  return { api, call };
}

describe('notifications API', () => {
  it('lists with cursor, limit and unreadOnly', async () => {
    const { api, call } = setup({ items: [], nextCursor: null });
    await expect(api.list({ cursor: ID, limit: 10, unreadOnly: true })).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
    expect(call().method).toBe('GET');
    expect(call().url).toBe(
      `http://api.test/v1/notifications?cursor=${ID}&limit=10&unreadOnly=true`,
    );
  });

  it('reads the unread count', async () => {
    const { api, call } = setup({ count: 4 });
    await expect(api.unreadCount()).resolves.toEqual({ count: 4 });
    expect(call()).toEqual({
      url: 'http://api.test/v1/notifications/unread-count',
      method: 'GET',
    });
  });

  it('marks one read with PATCH', async () => {
    const { api, call } = setup(null, 204);
    await api.markRead(ID);
    expect(call()).toEqual({
      url: `http://api.test/v1/notifications/${ID}/read`,
      method: 'PATCH',
    });
  });

  it('marks all read with POST', async () => {
    const { api, call } = setup(null, 204);
    await api.markAllRead();
    expect(call()).toEqual({ url: 'http://api.test/v1/notifications/read-all', method: 'POST' });
  });

  it('removes with DELETE', async () => {
    const { api, call } = setup(null, 204);
    await api.remove(ID);
    expect(call()).toEqual({ url: `http://api.test/v1/notifications/${ID}`, method: 'DELETE' });
  });
});
