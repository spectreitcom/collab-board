import { describe, expect, it, vi } from 'vitest';

import { createCommentsApi, createHttpClient } from './index.js';

const ID = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const USER = { id: ID, displayName: 'Ann' };
const THREAD = {
  id: ID,
  boardId: ID,
  elementId: null,
  x: 1,
  y: 2,
  detachedX: null,
  detachedY: null,
  status: 'OPEN',
  createdBy: USER,
  createdAt: '2026-12-07T10:00:00.000Z',
  resolvedAt: null,
  resolvedBy: null,
  version: 1,
  comments: [],
};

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
  const api = createCommentsApi(createHttpClient({ baseUrl: 'http://api.test', fetch: fetchMock }));
  const call = (): { url: string; method: string | undefined; body: unknown } => {
    const [input, init] = fetchMock.mock.calls[0] ?? [];
    const url = input instanceof URL ? input.href : (input as string);
    return {
      url,
      method: init?.method,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    };
  };
  return { api, call };
}

describe('comments API', () => {
  it('lists threads of a board', async () => {
    const { api, call } = setup({ items: [THREAD] });
    await expect(api.list(ID)).resolves.toEqual({ items: [THREAD] });
    expect(call()).toMatchObject({
      method: 'GET',
      url: `http://api.test/v1/boards/${ID}/comment-threads`,
    });
  });

  it('gets, resolves and reopens a thread', async () => {
    for (const [run, method, suffix] of [
      [(a: ReturnType<typeof setup>['api']) => a.get(ID), 'GET', ''],
      [(a: ReturnType<typeof setup>['api']) => a.resolve(ID), 'POST', '/resolve'],
      [(a: ReturnType<typeof setup>['api']) => a.reopen(ID), 'POST', '/reopen'],
    ] as const) {
      const { api, call } = setup(THREAD);
      await run(api);
      expect(call()).toMatchObject({
        method,
        url: `http://api.test/v1/comment-threads/${ID}${suffix}`,
      });
    }
  });

  it('creates a thread and replies', async () => {
    const created = setup(THREAD);
    await created.api.create(ID, { x: 1, y: 2, body: 'hi' });
    expect(created.call()).toMatchObject({
      method: 'POST',
      url: `http://api.test/v1/boards/${ID}/comment-threads`,
      body: { x: 1, y: 2, body: 'hi' },
    });
    const reply = setup(THREAD);
    await reply.api.reply(ID, { body: 'yo' });
    expect(reply.call()).toMatchObject({
      method: 'POST',
      url: `http://api.test/v1/comment-threads/${ID}/comments`,
      body: { body: 'yo' },
    });
  });

  it('updates a comment', async () => {
    const { api, call } = setup(THREAD);
    await api.update(ID, { body: 'x' });
    expect(call()).toMatchObject({
      method: 'PATCH',
      url: `http://api.test/v1/comments/${ID}`,
      body: { body: 'x' },
    });
  });

  it('removes a comment: the thread, or null when the thread was deleted', async () => {
    const kept = setup(THREAD);
    await expect(kept.api.remove(ID)).resolves.toEqual(THREAD);
    expect(kept.call()).toMatchObject({
      method: 'DELETE',
      url: `http://api.test/v1/comments/${ID}`,
    });
    const gone = setup(null, 204);
    await expect(gone.api.remove(ID)).resolves.toBeNull();
  });

  it('marks a thread seen', async () => {
    const { api, call } = setup(null, 204);
    await expect(api.seen(ID)).resolves.toBeUndefined();
    expect(call()).toMatchObject({
      method: 'POST',
      url: `http://api.test/v1/comment-threads/${ID}/seen`,
    });
  });

  it('searches mentionable users', async () => {
    const { api, call } = setup({ items: [] });
    await api.mentionable(ID, 'an n');
    expect(call()).toMatchObject({
      method: 'GET',
      url: `http://api.test/v1/boards/${ID}/mentionable-users?q=an+n`,
    });
  });
});
