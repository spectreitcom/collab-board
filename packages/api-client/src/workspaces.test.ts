import { describe, expect, it, vi } from 'vitest';

import { createHttpClient, createWorkspacesApi } from './index.js';

const INVITATION = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const WORKSPACE = '6f1c7a3e-2b1d-4c5e-9f00-1a2b3c4d5e6f';

const urlOf = (input: unknown): string => (input instanceof URL ? input.href : String(input));

describe('workspaces API', () => {
  it('accepts an invitation by id', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ workspaceId: WORKSPACE }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    const api = createWorkspacesApi(
      createHttpClient({ baseUrl: 'http://api.test', fetch: fetchMock }),
    );
    await expect(api.acceptInvitationById(INVITATION)).resolves.toEqual({
      workspaceId: WORKSPACE,
    });
    const [input, init] = fetchMock.mock.calls[0] ?? [];
    expect(urlOf(input)).toBe(`http://api.test/v1/invitations/by-id/${INVITATION}/accept`);
    expect(init?.method).toBe('POST');
  });
});
