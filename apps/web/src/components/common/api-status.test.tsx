import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiStatus } from './api-status';

function renderWithFetch(response: Response | Error) {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => (response instanceof Error ? Promise.reject(response) : Promise.resolve(response))),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ApiStatus />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ApiStatus', () => {
  it('reports an operational API', async () => {
    renderWithFetch(
      new Response(JSON.stringify({ status: 'ok', checks: { database: 'ok', redis: 'ok' } })),
    );
    expect(await screen.findByText('API operational')).toBeTruthy();
  });

  it('reports a degraded API (503) as unavailable', async () => {
    renderWithFetch(
      new Response(
        JSON.stringify({ status: 'error', checks: { database: 'ok', redis: 'error' } }),
        {
          status: 503,
        },
      ),
    );
    expect(await screen.findByText('API unavailable')).toBeTruthy();
  });

  it('reports network failures as unavailable', async () => {
    renderWithFetch(new TypeError('fetch failed'));
    expect(await screen.findByText('API unavailable')).toBeTruthy();
  });
});
