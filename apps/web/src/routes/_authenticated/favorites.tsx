import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';

import { BoardGrid } from '~/features/boards/components/board-card';
import { boardSearchQuery } from '~/features/boards/queries';

export const Route = createFileRoute('/_authenticated/favorites')({
  head: () => ({ meta: [{ title: 'Favorites · Board' }] }),
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(boardSearchQuery({ scope: 'favorites' })),
  component: FavoritesPage,
});

function FavoritesPage() {
  const boards = useQuery(boardSearchQuery({ scope: 'favorites' }));
  return (
    <section className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Favorites</h1>
      <BoardGrid
        label="Favorite boards"
        boards={boards.data?.items ?? []}
        showWorkspace
        empty="Star a board to keep it here."
      />
    </section>
  );
}
