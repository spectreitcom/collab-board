import { ApiError } from '@board/api-client';
import type { CommentThread, CommentThreadList } from '@board/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { type ReactNode, useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ list: vi.fn(), get: vi.fn() }));
vi.mock('~/services/api-client', () => ({ commentsApi: api }));

import { useViewportStore } from '../canvas/stores';
import { THREAD_GONE, THREAD_OPEN_FAILED, useCommentComposerStore } from './composer-store';
import { commentKeys } from './queries';
import { useThreadDeepLink } from './use-thread-deep-link';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const OTHER_BOARD = '5c6d7e8f-9a0b-4c1d-8e2f-3a4b5c6d7e8f';
const THREAD = '11111111-1111-4111-8111-111111111111';

const thread = (overrides: Partial<CommentThread> = {}): CommentThread => ({
  id: THREAD,
  boardId: BOARD,
  elementId: null,
  x: 400,
  y: 300,
  detachedX: null,
  detachedY: null,
  status: 'OPEN',
  createdBy: { id: 'u', displayName: 'Ann' },
  createdAt: '2026-12-07T10:00:00.000Z',
  resolvedAt: null,
  resolvedBy: null,
  version: 1,
  comments: [],
  ...overrides,
});

const list = (...items: CommentThread[]): CommentThreadList => ({ items });

describe('useThreadDeepLink', () => {
  let qc: QueryClient;
  const onHandled = vi.fn();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  const run = (threadId: string | undefined) =>
    renderHook(() => useThreadDeepLink(BOARD, threadId, onHandled), { wrapper });

  beforeEach(() => {
    qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    useViewportStore.getState().reset();
    useViewportStore.getState().setScreen({ width: 1000, height: 800 });
  });

  afterEach(() => {
    vi.clearAllMocks();
    useCommentComposerStore.getState().reset();
  });

  it('does nothing without a thread parameter', async () => {
    api.list.mockResolvedValue(list(thread()));
    run(undefined);
    await waitFor(() => expect(qc.getQueryData(commentKeys.board(BOARD))).toBeDefined());
    expect(useCommentComposerStore.getState().openThreadId).toBeNull();
    expect(onHandled).not.toHaveBeenCalled();
  });

  it('pans to a loaded thread, opens it and clears the parameter', async () => {
    api.list.mockResolvedValue(list(thread()));
    run(THREAD);
    await waitFor(() => expect(onHandled).toHaveBeenCalledTimes(1));
    expect(useCommentComposerStore.getState().openThreadId).toBe(THREAD);
    // The pin (400, 300) is in the middle of the 1000×800 canvas.
    expect(useViewportStore.getState().viewport).toEqual({ x: 100, y: 100, zoom: 1 });
    expect(api.get).not.toHaveBeenCalled();
  });

  it('opens a resolved thread too', async () => {
    api.list.mockResolvedValue(list(thread({ status: 'RESOLVED' })));
    run(THREAD);
    await waitFor(() => expect(onHandled).toHaveBeenCalled());
    expect(useCommentComposerStore.getState().openThreadId).toBe(THREAD);
  });

  it('fetches a thread missing from the list and adds it before opening', async () => {
    api.list.mockResolvedValue(list());
    api.get.mockResolvedValue(thread());
    run(THREAD);
    await waitFor(() => expect(onHandled).toHaveBeenCalledTimes(1));
    expect(api.get).toHaveBeenCalledWith(THREAD);
    expect(qc.getQueryData<CommentThreadList>(commentKeys.board(BOARD))?.items).toHaveLength(1);
    expect(useCommentComposerStore.getState().openThreadId).toBe(THREAD);
  });

  it('shows a notice when the thread no longer exists', async () => {
    api.list.mockResolvedValue(list());
    api.get.mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'Not found'));
    run(THREAD);
    await waitFor(() => expect(onHandled).toHaveBeenCalledTimes(1));
    expect(useCommentComposerStore.getState().notice).toBe(THREAD_GONE);
    expect(THREAD_GONE).toBe('This comment thread no longer exists');
    expect(useCommentComposerStore.getState().openThreadId).toBeNull();
  });

  it('treats a thread of another board as gone', async () => {
    api.list.mockResolvedValue(list());
    api.get.mockResolvedValue(thread({ boardId: OTHER_BOARD }));
    run(THREAD);
    await waitFor(() => expect(onHandled).toHaveBeenCalledTimes(1));
    expect(useCommentComposerStore.getState().notice).toBe(THREAD_GONE);
    expect(useCommentComposerStore.getState().openThreadId).toBeNull();
  });

  it('reports other failures without claiming the thread is gone', async () => {
    api.list.mockResolvedValue(list());
    api.get.mockRejectedValue(new ApiError(0, 'NETWORK_ERROR', 'Offline'));
    run(THREAD);
    await waitFor(() => expect(onHandled).toHaveBeenCalledTimes(1));
    expect(useCommentComposerStore.getState().notice).toBe(THREAD_OPEN_FAILED);
    expect(THREAD_OPEN_FAILED).toBe('The comment thread could not be opened.');
  });

  it('says so when the thread list cannot be loaded', async () => {
    api.list.mockRejectedValue(new ApiError(500, 'INTERNAL_ERROR', 'Boom'));
    run(THREAD);
    await waitFor(() => expect(onHandled).toHaveBeenCalledTimes(1));
    expect(useCommentComposerStore.getState().notice).toBe(THREAD_OPEN_FAILED);
    expect(api.get).not.toHaveBeenCalled();
  });

  it('opens the thread under StrictMode when the editor resets its stores on the simulated unmount', async () => {
    qc.setQueryData(commentKeys.board(BOARD), list(thread()));
    // The cached list stays as it is (no refetch result changes it).
    api.list.mockReturnValue(new Promise(() => {}));
    renderHook(
      () => {
        // Like BoardEditor: its cleanup clears the editor and comments stores.
        useEffect(
          () => () => {
            useCommentComposerStore.getState().reset();
            useViewportStore.getState().reset();
          },
          [],
        );
        useThreadDeepLink(BOARD, THREAD, onHandled);
      },
      // A StrictMode wrapper does not double-invoke the hook's effects; the root option does.
      { wrapper, reactStrictMode: true },
    );
    await waitFor(() => expect(onHandled).toHaveBeenCalled());
    expect(useCommentComposerStore.getState().openThreadId).toBe(THREAD);
    expect(useViewportStore.getState().viewport).toEqual({ x: 100, y: 100, zoom: 1 });
  });

  it('drops a pending fetch when the link changes to another thread', async () => {
    const SECOND = '22222222-2222-4222-8222-222222222222';
    api.list.mockResolvedValue(list(thread({ id: SECOND })));
    let resolveFirst: (value: CommentThread) => void = () => {};
    api.get.mockReturnValueOnce(
      new Promise<CommentThread>((resolve) => {
        resolveFirst = resolve;
      }),
    );
    const { rerender } = renderHook(
      ({ id }: { id: string }) => useThreadDeepLink(BOARD, id, onHandled),
      { wrapper, initialProps: { id: THREAD } },
    );
    await waitFor(() => expect(api.get).toHaveBeenCalledWith(THREAD));
    rerender({ id: SECOND });
    await waitFor(() => expect(useCommentComposerStore.getState().openThreadId).toBe(SECOND));
    expect(onHandled).toHaveBeenCalledTimes(1);
    resolveFirst(thread());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(useCommentComposerStore.getState().openThreadId).toBe(SECOND);
    expect(onHandled).toHaveBeenCalledTimes(1);
  });

  it('handles a link only once while the list refetches', async () => {
    api.list.mockResolvedValue(list(thread()));
    run(THREAD);
    await waitFor(() => expect(onHandled).toHaveBeenCalledTimes(1));
    useCommentComposerStore.getState().closeThread();
    api.list.mockResolvedValue(list(thread({ version: 2 })));
    await qc.refetchQueries({ queryKey: commentKeys.board(BOARD) });
    expect(onHandled).toHaveBeenCalledTimes(1);
    expect(useCommentComposerStore.getState().openThreadId).toBeNull();
  });
});
