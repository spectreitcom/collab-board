import { describe, expect, it, vi } from 'vitest';

import { createHttpClient, createMindMapsApi, mindMapConflictsOf } from './index.js';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const TOPIC = '6f1c7a3e-2b1d-4c5e-9f00-1a2b3c4d5e6f';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const urlOf = (input: unknown): string => (input instanceof URL ? input.href : String(input));

describe('mind maps API', () => {
  it('exposes the authoritative states of a version conflict', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(
        {
          code: 'VERSION_CONFLICT',
          reason: 'MIND_MAP_VERSION_CONFLICT',
          message: 'Changed',
          conflicts: [{ target: 'TOPIC', id: TOPIC, current: null }],
        },
        409,
      ),
    );
    const api = createMindMapsApi(
      createHttpClient({ baseUrl: 'http://api.test', fetch: fetchMock }),
    );
    const error = await api
      .apply({
        operationId: TOPIC,
        boardId: BOARD,
        clientId: 'tab',
        baseRevision: '0',
        operations: [{ type: 'DELETE_TOPIC', topicId: TOPIC, expectedVersion: 1, payload: {} }],
      })
      .catch((e: unknown) => e);
    expect(mindMapConflictsOf(error)).toEqual([{ target: 'TOPIC', id: TOPIC, current: null }]);
    expect(mindMapConflictsOf(new Error('x'))).toBeNull();
    expect(urlOf(fetchMock.mock.calls[0]![0])).toBe(
      `http://api.test/v1/boards/${BOARD}/mindmap/operations`,
    );
  });

  it('reads changes after a revision and saves the view state', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ boardId: BOARD, revision: '3', operations: [], hasMore: false }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(jsonResponse({ collapsed: [TOPIC] }));
    const api = createMindMapsApi(
      createHttpClient({ baseUrl: 'http://api.test', fetch: fetchMock }),
    );

    await expect(api.changes(BOARD, '2', 50)).resolves.toMatchObject({ revision: '3' });
    await api.saveViewState(BOARD, { collapsed: [TOPIC] });
    await expect(api.viewState(BOARD)).resolves.toEqual({ collapsed: [TOPIC] });

    expect(urlOf(fetchMock.mock.calls[0]![0])).toBe(
      `http://api.test/v1/boards/${BOARD}/mindmap/changes?afterRevision=2&limit=50`,
    );
    const [viewUrl, viewInit] = fetchMock.mock.calls[1]!;
    expect(urlOf(viewUrl)).toBe(`http://api.test/v1/boards/${BOARD}/mindmap/view`);
    expect(viewInit?.method).toBe('PUT');
  });
});
