import { useQuery } from '@tanstack/react-query';
import { createFileRoute, notFound } from '@tanstack/react-router';

import { BoardDetails } from '~/features/boards/components/board-details';
import { boardQuery } from '~/features/boards/queries';
import { isNotFound } from '~/lib/api-errors';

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
  component: BoardPage,
});

function BoardPage() {
  const { boardId } = Route.useParams();
  const board = useQuery(boardQuery(boardId));
  if (!board.data) return null;
  return (
    <section className="mx-auto w-full max-w-6xl px-4 py-10">
      <BoardDetails board={board.data} />
    </section>
  );
}
