import { describe, expect, it, vi } from 'vitest';

import { canvasConflictsOf, createCanvasApi, createHttpClient } from './index.js';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const ELEMENT = '6f1c7a3e-2b1d-4c5e-9f00-1a2b3c4d5e6f';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('canvas API', () => {
  it('exposes the authoritative states of a version conflict', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(
        {
          code: 'VERSION_CONFLICT',
          reason: 'ELEMENT_VERSION_CONFLICT',
          message: 'Changed',
          conflicts: [{ elementId: ELEMENT, element: null }],
        },
        409,
      ),
    );
    const api = createCanvasApi(createHttpClient({ baseUrl: 'http://api.test', fetch: fetchMock }));
    const error = await api
      .apply({
        operationId: ELEMENT,
        boardId: BOARD,
        clientId: 'tab',
        baseRevision: '0',
        operations: [
          { type: 'DELETE_ELEMENT', elementId: ELEMENT, expectedVersion: 1, payload: {} },
        ],
      })
      .catch((e: unknown) => e);
    expect(canvasConflictsOf(error)).toEqual([{ elementId: ELEMENT, element: null }]);
    expect(canvasConflictsOf(new Error('x'))).toBeNull();
    const [input] = fetchMock.mock.calls[0]!;
    expect(input instanceof URL ? input.href : input).toBe(
      `http://api.test/v1/boards/${BOARD}/operations`,
    );
  });
});
