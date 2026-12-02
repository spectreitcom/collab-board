import { useQuery } from '@tanstack/react-query';
import { ClientOnly, createFileRoute } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';

import { boardQuery } from '~/features/boards/queries';
import { canvasSnapshotQuery } from '~/features/canvas/queries';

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

function CanvasLoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex h-dvh flex-col items-center justify-center gap-3" role="alert">
      <p className="text-sm text-muted-foreground">The board content could not be loaded.</p>
      <button
        type="button"
        onClick={onRetry}
        className="rounded-md border px-3 py-1.5 text-sm hover:bg-accent"
      >
        Try again
      </button>
    </div>
  );
}

function BoardEditorPage() {
  const { boardId } = Route.useParams();
  const { user } = Route.useRouteContext();
  const board = useQuery(boardQuery(boardId));
  // The snapshot is loaded in the browser only, right before the editor starts (never cached across visits).
  const snapshot = useQuery({ ...canvasSnapshotQuery(boardId), enabled: board.data !== undefined });
  if (snapshot.isError) return <CanvasLoadError onRetry={() => void snapshot.refetch()} />;
  if (!board.data || !snapshot.data) return <EditorSkeleton />;
  return (
    <ClientOnly fallback={<EditorSkeleton />}>
      <Suspense fallback={<EditorSkeleton />}>
        <BoardEditor board={board.data} user={user} snapshot={snapshot.data} />
      </Suspense>
    </ClientOnly>
  );
}
