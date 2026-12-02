import type { BoardListOptions } from '@board/api-client';
import { queryOptions } from '@tanstack/react-query';

import { boardsApi } from '~/services/api-client';

export const boardKeys = {
  all: ['boards'] as const,
  workspace: (workspaceId: string, options: BoardListOptions) =>
    [...boardKeys.all, 'workspace', workspaceId, options] as const,
  search: (options: object) => [...boardKeys.all, 'search', options] as const,
  detail: (id: string) => [...boardKeys.all, 'detail', id] as const,
};

export const workspaceBoardsQuery = (workspaceId: string, options: BoardListOptions = {}) =>
  queryOptions({
    queryKey: boardKeys.workspace(workspaceId, options),
    queryFn: () => boardsApi.listInWorkspace(workspaceId, options),
  });

export const boardSearchQuery = (
  options: BoardListOptions & { scope?: 'all' | 'favorites' | 'recent' },
) =>
  queryOptions({ queryKey: boardKeys.search(options), queryFn: () => boardsApi.search(options) });

export const boardQuery = (id: string) =>
  queryOptions({ queryKey: boardKeys.detail(id), queryFn: () => boardsApi.get(id), retry: false });

/** Owner and explicit permissions; nested under the board key, so board invalidations refresh it too. */
export const boardPermissionsQuery = (boardId: string) =>
  queryOptions({
    queryKey: [...boardKeys.detail(boardId), 'permissions'] as const,
    queryFn: () => boardsApi.permissions(boardId),
  });

/** Pending board invitations (managers only). */
export const boardInvitationsQuery = (boardId: string) =>
  queryOptions({
    queryKey: [...boardKeys.detail(boardId), 'invitations'] as const,
    queryFn: () => boardsApi.invitations(boardId),
  });

/** Active share links (managers only). */
export const boardShareLinksQuery = (boardId: string) =>
  queryOptions({
    queryKey: [...boardKeys.detail(boardId), 'share-links'] as const,
    queryFn: () => boardsApi.shareLinks(boardId),
  });
