import { createFileRoute, notFound, Outlet } from '@tanstack/react-router';

import { boardQuery } from '~/features/boards/queries';
import { isNotFound } from '~/lib/api-errors';

/** Loads board metadata (SSR) for the editor and the settings page. */
export const Route = createFileRoute('/_authenticated/boards/$boardId')({
  loader: async ({ context, params }) => {
    try {
      return await context.queryClient.ensureQueryData(boardQuery(params.boardId));
    } catch (error) {
      if (isNotFound(error)) throw notFound();
      throw error;
    }
  },
  head: ({ loaderData }) => ({ meta: [{ title: `${loaderData?.name ?? 'Board'} · Board` }] }),
  component: Outlet,
});
