import { queryOptions } from '@tanstack/react-query';

import { commentsApi } from '~/services/api-client';

export const commentKeys = {
  all: ['comments'] as const,
  board: (boardId: string) => [...commentKeys.all, 'board', boardId] as const,
  mentionable: (boardId: string, q: string) =>
    [...commentKeys.all, 'mentionable', boardId, q] as const,
};

export const commentThreadsQuery = (boardId: string) =>
  queryOptions({
    queryKey: commentKeys.board(boardId),
    queryFn: () => commentsApi.list(boardId),
  });

export const mentionableQuery = (boardId: string, q: string) =>
  queryOptions({
    queryKey: commentKeys.mentionable(boardId, q),
    queryFn: () => commentsApi.mentionable(boardId, q),
    staleTime: 30_000,
  });
