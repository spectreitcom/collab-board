import { queryOptions } from '@tanstack/react-query';

import { workspacesApi } from '~/services/api-client';

export const workspaceKeys = {
  all: ['workspaces'] as const,
  list: () => [...workspaceKeys.all, 'list'] as const,
  detail: (id: string) => [...workspaceKeys.all, 'detail', id] as const,
  members: (id: string) => [...workspaceKeys.detail(id), 'members'] as const,
  invitations: (id: string) => [...workspaceKeys.detail(id), 'invitations'] as const,
};

export const workspacesQuery = () =>
  queryOptions({ queryKey: workspaceKeys.list(), queryFn: () => workspacesApi.list() });

export const workspaceQuery = (id: string) =>
  queryOptions({
    queryKey: workspaceKeys.detail(id),
    queryFn: () => workspacesApi.get(id),
    retry: false,
  });

export const workspaceMembersQuery = (id: string) =>
  queryOptions({ queryKey: workspaceKeys.members(id), queryFn: () => workspacesApi.members(id) });

export const workspaceInvitationsQuery = (id: string) =>
  queryOptions({
    queryKey: workspaceKeys.invitations(id),
    queryFn: () => workspacesApi.invitations(id),
  });
