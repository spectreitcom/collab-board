import type { CommentThread, CommentThreadList } from '@board/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ create: vi.fn(), mentionable: vi.fn() }));
vi.mock('~/services/api-client', () => ({
  commentsApi: { create: api.create, mentionable: api.mentionable },
}));

import { commentKeys } from '../queries';
import { CommentComposer } from './comment-composer';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const NOTE = '3c2b1a09-8f7e-4d6c-9b5a-4f3e2d1c0b9a';
const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const NOW = '2026-12-07T10:00:00.000Z';

const thread: CommentThread = {
  id: '5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a',
  boardId: BOARD,
  elementId: NOTE,
  x: 10,
  y: 20,
  detachedX: null,
  detachedY: null,
  status: 'OPEN',
  createdBy: { id: USER, displayName: 'Ada' },
  createdAt: NOW,
  resolvedAt: null,
  resolvedBy: null,
  version: 1,
  comments: [],
};

const onPosted = vi.fn();
const onCancel = vi.fn();
let qc: QueryClient;

function renderComposer(anchor = { elementId: NOTE as string | null, x: 10, y: 20 }) {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData<CommentThreadList>(commentKeys.board(BOARD), { items: [] });
  render(
    <QueryClientProvider client={qc}>
      <CommentComposer
        boardId={BOARD}
        anchor={anchor}
        position={{ x: 100, y: 100 }}
        onPosted={onPosted}
        onCancel={onCancel}
      />
    </QueryClientProvider>,
  );
  return screen.getByRole('combobox', { name: 'Comment' });
}

beforeEach(() => {
  vi.clearAllMocks();
  api.mentionable.mockResolvedValue({ items: [] });
});
afterEach(cleanup);

describe('CommentComposer', () => {
  it('posts the thread on Enter and puts it into the cache', async () => {
    api.create.mockResolvedValue(thread);
    const input = renderComposer();
    fireEvent.change(input, { target: { value: '  Looks good  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(onPosted).toHaveBeenCalledWith(thread));
    expect(api.create).toHaveBeenCalledWith(BOARD, {
      elementId: NOTE,
      x: 10,
      y: 20,
      body: 'Looks good',
    });
    expect(qc.getQueryData<CommentThreadList>(commentKeys.board(BOARD))?.items).toEqual([thread]);
  });

  it('omits the element for a free pin', async () => {
    api.create.mockResolvedValue({ ...thread, elementId: null });
    const input = renderComposer({ elementId: null, x: -5, y: 7 });
    fireEvent.change(input, { target: { value: 'here' } });
    fireEvent.click(screen.getByRole('button', { name: 'Post' }));
    await waitFor(() => expect(onPosted).toHaveBeenCalled());
    expect(api.create).toHaveBeenCalledWith(BOARD, { x: -5, y: 7, body: 'here' });
  });

  it('does not post an empty comment', () => {
    const input = renderComposer();
    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(api.create).not.toHaveBeenCalled();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Post' }).disabled).toBe(true);
  });

  it('shows an error and keeps the text when posting fails', async () => {
    api.create.mockRejectedValue(new Error('boom'));
    const input = renderComposer();
    fireEvent.change(input, { target: { value: 'hello' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect((await screen.findByRole('alert')).textContent).toMatch(/could not be posted/i);
    expect((input as HTMLTextAreaElement).value).toBe('hello');
    expect(onPosted).not.toHaveBeenCalled();
  });

  it('Escape cancels', () => {
    const input = renderComposer();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('an empty blur cancels, a blur with text does not', () => {
    const input = renderComposer();
    fireEvent.change(input, { target: { value: 'draft' } });
    fireEvent.blur(input);
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
