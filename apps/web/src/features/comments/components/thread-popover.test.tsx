import type { Comment, CommentThread, CommentThreadList } from '@board/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  seen: vi.fn(),
  reply: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  resolve: vi.fn(),
  reopen: vi.fn(),
  mentionable: vi.fn(),
}));
vi.mock('~/services/api-client', () => ({ commentsApi: api }));

import { useCommentComposerStore } from '../composer-store';
import { commentKeys } from '../queries';
import { ThreadPopover } from './thread-popover';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const ADA = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const BOB = '1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d';
const THREAD = '11111111-1111-4111-8111-111111111111';

const comment = (id: string, overrides: Partial<Comment> = {}): Comment => ({
  id,
  threadId: THREAD,
  author: { id: ADA, displayName: 'Ada Lovelace' },
  body: 'x',
  mentions: [],
  createdAt: new Date(Date.now() - 5 * 60_000).toISOString(),
  editedAt: null,
  deleted: false,
  ...overrides,
});

const base: CommentThread = {
  id: THREAD,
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
  comments: [
    comment('c1', {
      body: `Ask <@${BOB}> please`,
      mentions: [{ id: BOB, displayName: 'Bob' }],
      editedAt: '2026-12-01T11:00:00.000Z',
    }),
    comment('c2', { author: { id: BOB, displayName: 'Bob' }, body: 'Sure' }),
    comment('c3', { body: '', deleted: true }),
  ],
};

let qc: QueryClient;
const onClose = vi.fn();

function renderPopover(
  props: {
    thread?: CommentThread;
    canComment?: boolean;
    canManage?: boolean;
    userId?: string;
  } = {},
) {
  const thread = props.thread ?? base;
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData<CommentThreadList>(commentKeys.board(BOARD), { items: [thread] });
  render(
    <QueryClientProvider client={qc}>
      <div data-testid="outside" />
      <ThreadPopover
        thread={thread}
        position={{ x: 100, y: 100 }}
        userId={props.userId ?? ADA}
        canComment={props.canComment ?? true}
        canManage={props.canManage ?? false}
        onClose={onClose}
      />
    </QueryClientProvider>,
  );
  return screen.getByRole('dialog', { name: 'Comment thread' });
}

const cached = () => qc.getQueryData<CommentThreadList>(commentKeys.board(BOARD))?.items;
const item = (text: string) => screen.getByText(text).closest('li')!;

beforeEach(() => {
  vi.clearAllMocks();
  useCommentComposerStore.getState().reset();
  api.seen.mockResolvedValue(undefined);
  api.mentionable.mockResolvedValue({ items: [] });
});
afterEach(cleanup);

describe('ThreadPopover', () => {
  it('marks the thread as seen when it opens', () => {
    renderPopover();
    expect(api.seen).toHaveBeenCalledWith(THREAD);
  });

  it('lists comments with author, relative time, edited flag, mentions and deleted placeholders', () => {
    renderPopover();
    const first = item('please').closest('li')!;
    expect(within(first).getByText('Ada Lovelace')).toBeTruthy();
    expect(within(first).getByText('5 min ago')).toBeTruthy();
    expect(within(first).getByText('(edited)')).toBeTruthy();
    const mention = within(first).getByText('@Bob');
    expect(mention.className).toContain('text-primary');
    expect(screen.getByText('Comment deleted').className).toContain('text-muted-foreground');
  });

  it('offers Edit only to the author and Delete to the author or a manager', () => {
    renderPopover();
    fireEvent.click(within(item('please')).getByRole('button', { name: 'Comment actions' }));
    expect(screen.getByRole('menuitem', { name: 'Edit' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeTruthy();
    // Bob's comment: no actions for Ada without manage rights.
    expect(within(item('Sure')).queryByRole('button', { name: 'Comment actions' })).toBeNull();
    // Deleted comments have no actions.
    expect(
      within(item('Comment deleted')).queryByRole('button', { name: 'Comment actions' }),
    ).toBeNull();
    cleanup();
    renderPopover({ canManage: true });
    fireEvent.click(within(item('Sure')).getByRole('button', { name: 'Comment actions' }));
    expect(screen.queryByRole('menuitem', { name: 'Edit' })).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeTruthy();
  });

  it('edits a comment inline', async () => {
    const updated = { ...base, version: 2, comments: [comment('c1', { body: 'Changed' })] };
    api.update.mockResolvedValue(updated);
    renderPopover();
    fireEvent.click(within(item('please')).getByRole('button', { name: 'Comment actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    const input = screen.getByRole<HTMLTextAreaElement>('combobox', { name: 'Edit comment' });
    expect(input.value).toBe('Ask @Bob please');
    fireEvent.change(input, { target: { value: 'Changed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.update).toHaveBeenCalledWith('c1', { body: 'Changed' }));
    await waitFor(() => expect(cached()).toEqual([updated]));
  });

  it('keeps the edit open with the draft and shows a notice when saving fails', async () => {
    api.update.mockRejectedValue(new Error('boom'));
    renderPopover();
    fireEvent.click(within(item('please')).getByRole('button', { name: 'Comment actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    const input = screen.getByRole<HTMLTextAreaElement>('combobox', { name: 'Edit comment' });
    fireEvent.change(input, { target: { value: 'Changed' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() =>
      expect(useCommentComposerStore.getState().notice).toBe('The comment could not be saved.'),
    );
    expect(screen.getByRole<HTMLTextAreaElement>('combobox', { name: 'Edit comment' }).value).toBe(
      'Changed',
    );
  });

  it('asks before deleting and removes the whole thread when the server deleted it', async () => {
    api.remove.mockResolvedValue(null);
    renderPopover();
    fireEvent.click(within(item('please')).getByRole('button', { name: 'Comment actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(screen.getByText('Delete this comment?')).toBeTruthy();
    expect(api.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.remove).toHaveBeenCalledWith('c1'));
    await waitFor(() => expect(cached()).toEqual([]));
    expect(onClose).toHaveBeenCalled();
  });

  it('a deleted comment that leaves the thread updates it', async () => {
    const updated = { ...base, version: 2 };
    api.remove.mockResolvedValue(updated);
    renderPopover();
    fireEvent.click(within(item('please')).getByRole('button', { name: 'Comment actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(cached()).toEqual([updated]));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('resolves an open thread and reopens a resolved one', async () => {
    const resolved: CommentThread = { ...base, status: 'RESOLVED', version: 2 };
    api.resolve.mockResolvedValue(resolved);
    renderPopover();
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }));
    await waitFor(() => expect(cached()).toEqual([resolved]));
    expect(api.resolve).toHaveBeenCalledWith(THREAD);
    cleanup();
    api.reopen.mockResolvedValue({ ...base, version: 3 });
    renderPopover({ thread: resolved });
    fireEvent.click(screen.getByRole('button', { name: 'Reopen' }));
    await waitFor(() => expect(api.reopen).toHaveBeenCalledWith(THREAD));
  });

  it('posts a reply and keeps the draft when it fails', async () => {
    api.reply.mockRejectedValueOnce(new Error('boom'));
    renderPopover();
    const input = screen.getByRole<HTMLTextAreaElement>('combobox', { name: 'Reply' });
    fireEvent.change(input, { target: { value: 'Me too' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() =>
      expect(useCommentComposerStore.getState().notice).toBe('The reply could not be posted.'),
    );
    expect(input.value).toBe('Me too');
    const updated = { ...base, version: 2 };
    api.reply.mockResolvedValueOnce(updated);
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }));
    await waitFor(() => expect(cached()).toEqual([updated]));
    expect(api.reply).toHaveBeenLastCalledWith(THREAD, { body: 'Me too' });
    await waitFor(() => expect(input.value).toBe(''));
  });

  it('keeps an unsent reply per thread when the popover closes', () => {
    const dialog = renderPopover();
    const input = screen.getByRole<HTMLTextAreaElement>('combobox', { name: 'Reply' });
    fireEvent.change(input, { target: { value: 'Half a thought' } });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    cleanup();
    renderPopover();
    expect(screen.getByRole<HTMLTextAreaElement>('combobox', { name: 'Reply' }).value).toBe(
      'Half a thought',
    );
    cleanup();
    renderPopover({ thread: { ...base, id: '22222222-2222-4222-8222-222222222222' } });
    expect(screen.getByRole<HTMLTextAreaElement>('combobox', { name: 'Reply' }).value).toBe('');
  });

  it('without comment rights shows no reply box, Resolve or actions', () => {
    renderPopover({ canComment: false, canManage: true });
    expect(screen.queryByRole('combobox', { name: 'Reply' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Resolve' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Comment actions' })).toBeNull();
  });

  it('closes on Escape and on a click outside', () => {
    const dialog = renderPopover();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.pointerDown(within(dialog).getByText('Sure'));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.pointerDown(screen.getByTestId('outside'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
