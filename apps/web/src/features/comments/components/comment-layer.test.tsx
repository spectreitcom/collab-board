import type { CanvasElement, Comment, CommentThread } from '@board/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  mentionable: vi.fn(),
  seen: vi.fn(),
}));
vi.mock('~/services/api-client', () => ({ commentsApi: api }));
vi.mock('../../collaboration/realtime/board-session', () => ({
  subscribeBoardSession: () => () => {},
}));

import {
  resetEditorStores,
  useCanvasStore,
  useToolStore,
  useViewportStore,
} from '~/features/canvas/stores';

import { removeThread } from '../cache';
import { useCommentComposerStore } from '../composer-store';
import { THREAD_GONE } from '../use-thread-deep-link';
import { CommentLayer } from './comment-layer';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const NOTE = '3c2b1a09-8f7e-4d6c-9b5a-4f3e2d1c0b9a';
const GONE = '7e6d5c4b-3a29-4180-9f8e-7d6c5b4a3928';
const NOW = '2026-12-07T10:00:00.000Z';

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
  createdAt: NOW,
  updatedAt: NOW,
  createdBy: USER,
  updatedBy: USER,
} as unknown as CanvasElement;

const comment = (id: string): Comment => ({
  id,
  threadId: 't',
  author: { id: USER, displayName: 'Ada Lovelace' },
  body: 'x',
  mentions: [],
  createdAt: NOW,
  editedAt: null,
  deleted: false,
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
  createdBy: { id: USER, displayName: 'Ada Lovelace' },
  createdAt: NOW,
  resolvedAt: null,
  resolvedBy: null,
  version: 1,
  comments: [comment(`${id}-1`)],
  ...overrides,
});

const attached = thread('11111111-1111-4111-8111-111111111111', {
  elementId: NOTE,
  x: 10,
  y: 20,
  comments: [comment('c1'), comment('c2'), comment('c3')],
});
const resolved = thread('22222222-2222-4222-8222-222222222222', { status: 'RESOLVED' });
const detached = thread('33333333-3333-4333-8333-333333333333', {
  elementId: GONE,
  x: 5,
  y: 5,
  detachedX: 400,
  detachedY: 300,
});

function renderLayer(props: { showPins?: boolean } = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <CommentLayer
        boardId={BOARD}
        showPins={props.showPins ?? true}
        userId={USER}
        canComment
        canManage={false}
      />
    </QueryClientProvider>,
  );
  return qc;
}

beforeEach(() => {
  vi.clearAllMocks();
  resetEditorStores();
  useCommentComposerStore.getState().reset();
  useCanvasStore
    .getState()
    .start({ boardId: BOARD, userId: USER, canEdit: true, canComment: true }, [note]);
  useViewportStore.setState({ viewport: { x: 10, y: 20, zoom: 2 } });
  api.list.mockResolvedValue({ items: [attached, resolved, detached] });
  api.mentionable.mockResolvedValue({ items: [] });
  api.seen.mockResolvedValue(undefined);
});
afterEach(cleanup);

describe('CommentLayer', () => {
  it('does not block canvas pointer events', () => {
    renderLayer();
    expect(screen.getByTestId('comment-layer').className).toContain('pointer-events-none');
  });

  it('shows open threads at their screen position with initials and the reply count', async () => {
    renderLayer();
    const pin = await screen.findByRole('button', { name: /Ada Lovelace, 2 replies/ });
    expect(pin.textContent).toContain('AL');
    expect(screen.getByTestId(`comment-reply-count-${attached.id}`).textContent).toBe('2');
    // (100 + 10) * 2 + 10, (50 + 20) * 2 + 20
    expect(pin.style.left).toBe('230px');
    expect(pin.style.top).toBe('160px');
    expect(pin.className).toContain('pointer-events-auto');
  });

  it('hides resolved threads unless the open panel filter includes them', async () => {
    renderLayer();
    await screen.findAllByTestId(/^comment-pin-/);
    expect(screen.queryByTestId(`comment-pin-${resolved.id}`)).toBeNull();
    act(() => useCommentComposerStore.getState().setFilter('ALL'));
    expect(screen.queryByTestId(`comment-pin-${resolved.id}`)).toBeNull();
    act(() => useCommentComposerStore.getState().setPanelOpen(true));
    expect(screen.getByTestId(`comment-pin-${resolved.id}`)).toBeTruthy();
    act(() => useCommentComposerStore.getState().setFilter('RESOLVED'));
    expect(screen.getByTestId(`comment-pin-${resolved.id}`)).toBeTruthy();
    expect(screen.getByTestId(`comment-pin-${attached.id}`)).toBeTruthy();
  });

  it('draws a detached pin dashed at the stored position', async () => {
    renderLayer();
    const pin = await screen.findByTestId(`comment-pin-${detached.id}`);
    expect(pin.getAttribute('title')).toBe('Element deleted');
    expect(pin.className).toContain('border-dashed');
    expect(pin.style.left).toBe('810px');
  });

  it('hides all pins when comments are hidden', async () => {
    renderLayer({ showPins: false });
    await waitFor(() => expect(api.list).toHaveBeenCalled());
    expect(screen.queryAllByTestId(/^comment-pin-/)).toHaveLength(0);
  });

  it('clicking a pin opens its popover and does not start a composer', async () => {
    renderLayer();
    const pin = await screen.findByTestId(`comment-pin-${attached.id}`);
    fireEvent.pointerDown(pin);
    fireEvent.click(pin);
    expect(useCommentComposerStore.getState().openThreadId).toBe(attached.id);
    expect(useCommentComposerStore.getState().anchor).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Comment thread' })).toBeTruthy();
    expect(pin.getAttribute('aria-pressed')).toBe('true');
    expect(api.seen).toHaveBeenCalledWith(attached.id);
  });

  it('only one of the composer and the popover is open', async () => {
    renderLayer();
    await screen.findAllByTestId(/^comment-pin-/);
    act(() => useCommentComposerStore.getState().openThread(attached.id));
    expect(screen.getByRole('dialog', { name: 'Comment thread' })).toBeTruthy();
    act(() => useCommentComposerStore.getState().open({ elementId: null, x: 0, y: 0 }));
    expect(screen.queryByRole('dialog', { name: 'Comment thread' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'New comment' })).toBeTruthy();
    act(() => useCommentComposerStore.getState().openThread(attached.id));
    expect(screen.queryByRole('dialog', { name: 'New comment' })).toBeNull();
  });

  it('closes the popover with a notice when the open thread is deleted elsewhere', async () => {
    const qc = renderLayer();
    await screen.findAllByTestId(/^comment-pin-/);
    act(() => useCommentComposerStore.getState().openThread(attached.id));
    expect(screen.getByRole('dialog', { name: 'Comment thread' })).toBeTruthy();
    act(() => removeThread(qc, BOARD, attached.id));
    await waitFor(() => expect(useCommentComposerStore.getState().openThreadId).toBeNull());
    expect(useCommentComposerStore.getState().notice).toBe(THREAD_GONE);
    expect(screen.queryByRole('dialog', { name: 'Comment thread' })).toBeNull();
  });

  it('opens a resolved thread from the panel even without its pin', async () => {
    renderLayer();
    await screen.findAllByTestId(/^comment-pin-/);
    act(() => useCommentComposerStore.getState().openThread(resolved.id));
    expect(screen.getByRole('button', { name: 'Reopen' })).toBeTruthy();
  });

  it('leaving the comment tool closes the composer but not an open popover', async () => {
    useToolStore.getState().setTool('comment');
    renderLayer();
    await screen.findAllByTestId(/^comment-pin-/);
    act(() => useCommentComposerStore.getState().open({ elementId: null, x: 0, y: 0 }));
    act(() => useToolStore.getState().setTool('rectangle'));
    expect(useCommentComposerStore.getState().anchor).toBeNull();
    act(() => useCommentComposerStore.getState().openThread(attached.id));
    act(() => useToolStore.getState().setTool('select'));
    expect(useCommentComposerStore.getState().openThreadId).toBe(attached.id);
  });

  it('shows a notice about a failed action', () => {
    renderLayer();
    act(() => useCommentComposerStore.getState().showNotice('The reply could not be posted.'));
    expect(screen.getByTestId('comments-notice').textContent).toBe(
      'The reply could not be posted.',
    );
  });

  it('opens the composer at the anchor and returns to select after posting', async () => {
    api.create.mockResolvedValue(thread('44444444-4444-4444-8444-444444444444'));
    useToolStore.getState().setTool('comment');
    renderLayer();
    act(() => useCommentComposerStore.getState().open({ elementId: NOTE, x: 10, y: 20 }));
    const input = screen.getByRole('combobox', { name: 'Comment' });
    fireEvent.change(input, { target: { value: 'hi' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(useCommentComposerStore.getState().anchor).toBeNull());
    expect(useToolStore.getState().activeTool).toBe('select');
  });

  it('posts a free pin at the last position when the anchored element was deleted', async () => {
    api.create.mockResolvedValue(thread('55555555-5555-4555-8555-555555555555'));
    renderLayer();
    act(() => useCommentComposerStore.getState().open({ elementId: NOTE, x: 10, y: 20 }));
    act(() => useCanvasStore.getState().remove([NOTE]));
    const input = screen.getByRole('combobox', { name: 'Comment' });
    fireEvent.change(input, { target: { value: 'hi' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(api.create).toHaveBeenCalled());
    expect(api.create).toHaveBeenCalledWith(BOARD, { x: 110, y: 70, body: 'hi' });
  });
});
