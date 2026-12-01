import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';

import { BoardGrid } from '~/features/boards/components/board-card';
import { boardSearchQuery } from '~/features/boards/queries';

export const Route = createFileRoute('/_authenticated/recent')({
  head: () => ({ meta: [{ title: 'Recent boards · Board' }] }),
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(boardSearchQuery({ scope: 'recent' })),
  component: RecentBoardsPage,
});

function RecentBoardsPage() {
  const boards = useQuery(boardSearchQuery({ scope: 'recent' }));
  return (
    <section className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Recent boards</h1>
      <BoardGrid
        label="Recent boards"
        boards={boards.data?.items ?? []}
        showWorkspace
        empty="No boards yet."
      />
    </section>
  );
}
