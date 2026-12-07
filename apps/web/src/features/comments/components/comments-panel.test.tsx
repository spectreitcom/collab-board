import type { CanvasElement, Comment, CommentThread } from '@board/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ list: vi.fn() }));
vi.mock('~/services/api-client', () => ({ commentsApi: { list: api.list } }));

import { resetEditorStores, useCanvasStore, useViewportStore } from '~/features/canvas/stores';

import { useCommentComposerStore } from '../composer-store';
import { CommentsPanel } from './comments-panel';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const ADA = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const BOB = '1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d';
const NOTE = '3c2b1a09-8f7e-4d6c-9b5a-4f3e2d1c0b9a';
const GONE = '7e6d5c4b-3a29-4180-9f8e-7d6c5b4a3928';

const note = {
  id: NOTE,
  boardId: BOARD,
  type: 'STICKY_NOTE',
  x: 100,
  y: 50,
  width: 200,
  height: 200,
  rotation: 0,
  opacity: 1,
  locked: false,
  visible: true,
  parentId: null,
  orderKey: 'a0',
  properties: { text: '' },
  version: 1,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  createdBy: ADA,
  updatedBy: ADA,
} as unknown as CanvasElement;

const comment = (id: string, overrides: Partial<Comment> = {}): Comment => ({
  id,
  threadId: 't',
  author: { id: ADA, displayName: 'Ada Lovelace' },
  body: 'x',
  mentions: [],
  createdAt: '2026-12-01T10:00:00.000Z',
  editedAt: null,
  deleted: false,
  ...overrides,
});

const thread = (id: string, overrides: Partial<CommentThread> = {}): CommentThread => ({
  id,
  boardId: BOARD,
  elementId: null,
  x: 0,
  y: 0,
  detachedX: null,
  detachedY: null,
  status: 'OPEN',
  createdBy: { id: ADA, displayName: 'Ada Lovelace' },
  createdAt: '2026-12-01T10:00:00.000Z',
  resolvedAt: null,
  resolvedBy: null,
  version: 1,
  comments: [comment(`${id}-1`)],
  ...overrides,
});

const older = thread('11111111-1111-4111-8111-111111111111', {
  elementId: NOTE,
  x: 10,
  y: 20,
  comments: [
    comment('c1', {
      body: `Ask <@${BOB}> about this`,
      mentions: [{ id: BOB, displayName: 'Bob' }],
    }),
  ],
});
const newer = thread('22222222-2222-4222-8222-222222222222', {
  createdBy: { id: BOB, displayName: 'Bob' },
  comments: [
    comment('c2', { author: { id: BOB, displayName: 'Bob' }, body: 'First' }),
    comment('c3', { body: 'Reply', createdAt: '2026-12-05T10:00:00.000Z' }),
    comment('c4', { body: 'Another', createdAt: '2026-12-06T10:00:00.000Z' }),
  ],
});
const resolved = thread('33333333-3333-4333-8333-333333333333', {
  status: 'RESOLVED',
  comments: [comment('c5', { body: 'Done here' })],
  resolvedAt: '2026-12-02T10:00:00.000Z',
});
const detached = thread('44444444-4444-4444-8444-444444444444', {
  elementId: GONE,
  x: 5,
  y: 5,
  detachedX: 400,
  detachedY: 300,
  createdAt: '2026-12-03T10:00:00.000Z',
  comments: [comment('c6', { body: 'Orphan', createdAt: '2026-12-03T10:00:00.000Z' })],
});

function renderPanel() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <CommentsPanel boardId={BOARD} />
    </QueryClientProvider>,
  );
}

const rows = () =>
  screen.getAllByRole('button').filter((button) => button.dataset.threadId !== undefined);
const loaded = () => screen.findByText('Ask @Bob about this');

beforeEach(() => {
  vi.clearAllMocks();
  resetEditorStores();
  useCommentComposerStore.getState().reset();
  useCanvasStore
    .getState()
    .start({ boardId: BOARD, userId: ADA, canEdit: true, canComment: true }, [note]);
  useViewportStore.setState({
    viewport: { x: 0, y: 0, zoom: 2 },
    screen: { width: 800, height: 600 },
  });
  api.list.mockResolvedValue({ items: [older, resolved, newer, detached] });
});
afterEach(cleanup);

describe('CommentsPanel', () => {
  it('lists open threads by default, the most recently active first', async () => {
    renderPanel();
    await loaded();
    expect(rows().map((row) => row.dataset.threadId)).toEqual([newer.id, detached.id, older.id]);
    expect(screen.getByRole('radio', { name: 'Open' }).getAttribute('aria-checked')).toBe('true');
  });

  it('shows only resolved threads under Resolved, and every thread under All', async () => {
    renderPanel();
    await loaded();
    fireEvent.click(screen.getByRole('radio', { name: 'Resolved' }));
    expect(rows().map((row) => row.dataset.threadId)).toEqual([resolved.id]);
    expect(useCommentComposerStore.getState().filter).toBe('RESOLVED');
    fireEvent.click(screen.getByRole('radio', { name: 'All' }));
    expect(rows()).toHaveLength(4);
  });

  it('shows the excerpt with mentions, the author and the reply count', async () => {
    renderPanel();
    await loaded();
    const first = rows().find((row) => row.dataset.threadId === older.id)!;
    expect(first.textContent).toContain('Ask @Bob about this');
    expect(first.textContent).toContain('Ada Lovelace');
    const busy = rows().find((row) => row.dataset.threadId === newer.id)!;
    expect(within(busy).getByText('2 replies')).toBeTruthy();
  });

  it('names a row by its content for screen readers', async () => {
    renderPanel();
    await loaded();
    expect(
      screen.getByRole('button', { name: /Ada Lovelace.*Ask @Bob about this/ }).dataset.threadId,
    ).toBe(older.id);
  });

  it('marks a thread whose element was deleted as Detached', async () => {
    renderPanel();
    await loaded();
    const orphan = rows().find((row) => row.dataset.threadId === detached.id)!;
    expect(within(orphan).getByText('Detached')).toBeTruthy();
    const attached = rows().find((row) => row.dataset.threadId === older.id)!;
    expect(within(attached).queryByText('Detached')).toBeNull();
  });

  it('clicking a row centers the pin and opens its popover', async () => {
    renderPanel();
    await loaded();
    fireEvent.click(rows().find((row) => row.dataset.threadId === older.id)!);
    // Pin at (110, 70) * zoom 2 lands in the middle of the 800 x 600 canvas.
    expect(useViewportStore.getState().viewport).toEqual({ x: 400 - 220, y: 300 - 140, zoom: 2 });
    expect(useCommentComposerStore.getState().openThreadId).toBe(older.id);
  });

  it('says so when the filter has no threads', async () => {
    api.list.mockResolvedValue({ items: [older] });
    renderPanel();
    await loaded();
    fireEvent.click(screen.getByRole('radio', { name: 'Resolved' }));
    expect(screen.getByText('No resolved comments.')).toBeTruthy();
  });
});
