import type { Board, UserProfile } from '@board/contracts';
import { useQuery } from '@tanstack/react-query';
import { ClientOnly, createFileRoute } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';
import { z } from 'zod';

import { boardQuery } from '~/features/boards/queries';
import { canvasSnapshotQuery } from '~/features/canvas/queries';
import { mindMapSnapshotQuery, mindMapViewStateQuery } from '~/features/mindmaps/queries';

// Konva needs the DOM: the editor bundles are loaded only in the browser (spec section 21).
const BoardEditor = lazy(() => import('~/features/canvas/components/editor/board-editor'));
const MindMapEditor = lazy(() => import('~/features/mindmaps/components/mindmap-editor'));

/** `thread`: a comment thread to open (notification links); a malformed value is ignored. */
const searchSchema = z.object({ thread: z.uuid().optional().catch(undefined) });

export const Route = createFileRoute('/_authenticated/boards/$boardId/')({
  staticData: { fullscreen: true },
  validateSearch: searchSchema,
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
  if (!board.data) return <EditorSkeleton />;
  return board.data.kind === 'MIND_MAP' ? (
    <MindMapPage board={board.data} user={user} />
  ) : (
    <WhiteboardPage board={board.data} user={user} />
  );
}

interface EditorPageProps {
  board: Board;
  user: UserProfile;
}

function WhiteboardPage({ board, user }: EditorPageProps) {
  const { thread } = Route.useSearch();
  const navigate = Route.useNavigate();
  // The snapshot is loaded in the browser only, right before the editor starts (never cached across visits).
  const snapshot = useQuery(canvasSnapshotQuery(board.id));
  if (snapshot.isError) return <CanvasLoadError onRetry={() => void snapshot.refetch()} />;
  if (!snapshot.data) return <EditorSkeleton />;
  return (
    <ClientOnly fallback={<EditorSkeleton />}>
      <Suspense fallback={<EditorSkeleton />}>
        <BoardEditor
          board={board}
          user={user}
          snapshot={snapshot.data}
          threadId={thread}
          // Handled once: the parameter goes away without a new history entry.
          onThreadHandled={() =>
            void navigate({ search: (prev) => ({ ...prev, thread: undefined }), replace: true })
          }
        />
      </Suspense>
    </ClientOnly>
  );
}

function MindMapPage({ board, user }: EditorPageProps) {
  // Read once when the editor opens, like the canvas snapshot; the editor owns the state from then on.
  const snapshot = useQuery(mindMapSnapshotQuery(board.id));
  const viewState = useQuery(mindMapViewStateQuery(board.id));
  if (snapshot.isError || viewState.isError) {
    return (
      <CanvasLoadError
        onRetry={() => {
          if (snapshot.isError) void snapshot.refetch();
          if (viewState.isError) void viewState.refetch();
        }}
      />
    );
  }
  if (!snapshot.data || !viewState.data) return <EditorSkeleton />;
  return (
    <ClientOnly fallback={<EditorSkeleton />}>
      <Suspense fallback={<EditorSkeleton />}>
        <MindMapEditor
          board={board}
          user={user}
          snapshot={snapshot.data}
          viewState={viewState.data}
        />
      </Suspense>
    </ClientOnly>
  );
}
