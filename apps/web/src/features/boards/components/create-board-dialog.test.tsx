import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CreateBoardDialog } from './create-board-dialog';

const api = vi.hoisted(() => ({ create: vi.fn(), navigate: vi.fn() }));
vi.mock('~/services/api-client', () => ({ boardsApi: { create: api.create } }));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => api.navigate }));

const WORKSPACE = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';

function openDialog() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CreateBoardDialog workspaceId={WORKSPACE} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'New board' }));
  return screen.getByRole('dialog', { name: 'New board' });
}

describe('CreateBoardDialog', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('creates a whiteboard by default', async () => {
    api.create.mockResolvedValue({ id: 'new-board' });
    openDialog();
    const type = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Type' });
    expect([...type.options].map((o) => o.text)).toEqual(['Whiteboard', 'Mind map']);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Sketches' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create board' }));

    await waitFor(() => expect(api.navigate).toHaveBeenCalled());
    expect(api.create).toHaveBeenCalledExactlyOnceWith(WORKSPACE, {
      name: 'Sketches',
      visibility: 'WORKSPACE',
      kind: 'WHITEBOARD',
    });
  });

  it('sends kind MIND_MAP when Mind map is selected', async () => {
    api.create.mockResolvedValue({ id: 'new-map' });
    openDialog();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Roadmap' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Type' }), {
      target: { value: 'MIND_MAP' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create board' }));

    await waitFor(() =>
      expect(api.navigate).toHaveBeenCalledWith({
        to: '/boards/$boardId',
        params: { boardId: 'new-map' },
      }),
    );
    expect(api.create).toHaveBeenCalledExactlyOnceWith(WORKSPACE, {
      name: 'Roadmap',
      visibility: 'WORKSPACE',
      kind: 'MIND_MAP',
    });
  });
});
