import { queryOptions } from '@tanstack/react-query';

import { mindMapsApi } from '~/services/api-client';

export const mindMapKeys = {
  all: (boardId: string) => ['mindmap', boardId] as const,
  snapshot: (boardId: string) => [...mindMapKeys.all(boardId), 'snapshot'] as const,
  viewState: (boardId: string) => [...mindMapKeys.all(boardId), 'view'] as const,
};

/**
 * Initial mind map snapshot for the editor. Read once when the editor opens: from then on the store is the
 * client-side state and changes flow through the mind map sync, so the snapshot is never refetched in the background.
 */
export const mindMapSnapshotQuery = (boardId: string) =>
  queryOptions({
    queryKey: mindMapKeys.snapshot(boardId),
    queryFn: ({ signal }) => mindMapsApi.snapshot(boardId, signal),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: 1,
  });

/** The user's own folding state, read once with the snapshot (the editor saves it, never refetches it). */
export const mindMapViewStateQuery = (boardId: string) =>
  queryOptions({
    queryKey: mindMapKeys.viewState(boardId),
    queryFn: () => mindMapsApi.viewState(boardId),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: 1,
  });
