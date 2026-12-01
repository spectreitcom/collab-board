import { useQuery } from '@tanstack/react-query';
import { ClientOnly, createFileRoute } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';

import { boardQuery } from '~/features/boards/queries';

// Konva needs the DOM: the editor bundle is loaded only in the browser (spec section 21).
const BoardEditor = lazy(() => import('~/features/canvas/components/editor/board-editor'));

export const Route = createFileRoute('/_authenticated/boards/$boardId/')({
  staticData: { fullscreen: true },
  component: BoardEditorPage,
});

function EditorSkeleton() {
  return (
    <div className="flex h-dvh flex-col" aria-busy="true" aria-label="Loading the board editor">
      <div className="h-12 border-b" />
      <div className="flex-1 animate-pulse bg-slate-50 dark:bg-slate-900" />
    </div>
  );
}

function BoardEditorPage() {
  const { boardId } = Route.useParams();
  const { user } = Route.useRouteContext();
  const board = useQuery(boardQuery(boardId));
  if (!board.data) return <EditorSkeleton />;
  return (
    <ClientOnly fallback={<EditorSkeleton />}>
      <Suspense fallback={<EditorSkeleton />}>
        <BoardEditor board={board.data} user={user} />
      </Suspense>
    </ClientOnly>
  );
}
