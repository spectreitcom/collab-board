import { queryOptions } from '@tanstack/react-query';

import { canvasApi } from '~/services/api-client';

/**
 * Initial canvas snapshot for the editor. Read once when the editor opens: from then on the editor model is the
 * client-side state and changes flow through the canvas sync, so the snapshot is never refetched in the background.
 */
export const canvasSnapshotQuery = (boardId: string) =>
  queryOptions({
    queryKey: ['canvas', boardId, 'snapshot'] as const,
    queryFn: ({ signal }) => canvasApi.snapshot(boardId, signal),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: 1,
  });
