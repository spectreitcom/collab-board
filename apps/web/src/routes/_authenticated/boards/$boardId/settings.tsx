import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';

import { BoardDetails } from '~/features/boards/components/board-details';
import { boardQuery } from '~/features/boards/queries';

export const Route = createFileRoute('/_authenticated/boards/$boardId/settings')({
  head: () => ({ meta: [{ title: 'Board settings · Board' }] }),
  component: BoardSettingsPage,
});

function BoardSettingsPage() {
  const { boardId } = Route.useParams();
  const board = useQuery(boardQuery(boardId));
  if (!board.data) return null;
  return (
    <section className="mx-auto w-full max-w-6xl px-4 py-10">
      <BoardDetails board={board.data} />
    </section>
  );
}
