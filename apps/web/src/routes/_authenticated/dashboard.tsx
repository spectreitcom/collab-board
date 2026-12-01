import { Button } from '@board/ui/components/button';
import { Input } from '@board/ui/components/input';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Search } from 'lucide-react';
import { type ReactNode, useDeferredValue, useState } from 'react';

import { BoardGrid } from '~/features/boards/components/board-card';
import { boardSearchQuery } from '~/features/boards/queries';
import { CreateWorkspaceDialog } from '~/features/workspaces/components/create-workspace-dialog';
import { WorkspaceList } from '~/features/workspaces/components/workspace-list';
import { workspacesQuery } from '~/features/workspaces/queries';

export const Route = createFileRoute('/_authenticated/dashboard')({
  head: () => ({ meta: [{ title: 'Dashboard · Board' }] }),
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.ensureQueryData(workspacesQuery()),
      context.queryClient.ensureQueryData(boardSearchQuery({ scope: 'favorites' })),
      context.queryClient.ensureQueryData(boardSearchQuery({ scope: 'recent' })),
    ]);
  },
  component: DashboardPage,
});

function DashboardPage() {
  const { user } = Route.useRouteContext();
  const workspaces = useQuery(workspacesQuery());
  const favorites = useQuery(boardSearchQuery({ scope: 'favorites' }));
  const recent = useQuery(boardSearchQuery({ scope: 'recent' }));
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search.trim());
  const results = useQuery({ ...boardSearchQuery({ query }), enabled: query.length > 0 });

  const hasWorkspaces = (workspaces.data?.items.length ?? 0) > 0;

  return (
    <section className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-10 lg:grid-cols-[16rem_1fr]">
      <aside className="grid content-start gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-muted-foreground uppercase">Workspaces</h2>
        </div>
        {workspaces.data ? <WorkspaceList workspaces={workspaces.data.items} /> : null}
        <CreateWorkspaceDialog />
        <nav className="grid gap-1 border-t pt-3 text-sm">
          <Link to="/favorites" className="rounded-md px-3 py-1.5 hover:bg-accent">
            Favorites
          </Link>
          <Link to="/recent" className="rounded-md px-3 py-1.5 hover:bg-accent">
            Recent boards
          </Link>
        </nav>
      </aside>

      <div className="grid content-start gap-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Welcome, {user.displayName}</h1>
            <p className="text-muted-foreground">Pick up where you left off.</p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search
              className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              type="search"
              aria-label="Search boards"
              placeholder="Search boards"
              className="pl-8"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
        </div>

        {!hasWorkspaces ? (
          <div className="grid justify-items-center gap-4 rounded-xl border border-dashed p-12 text-center">
            <div>
              <h2 className="text-lg font-semibold">Create your first workspace</h2>
              <p className="text-sm text-muted-foreground">
                Workspaces hold your team and its boards. Invite people once it is set up.
              </p>
            </div>
            <CreateWorkspaceDialog trigger={<Button>Create workspace</Button>} />
          </div>
        ) : query ? (
          <BoardSection title={`Results for “${query}”`}>
            <BoardGrid
              label="Search results"
              boards={results.data?.items ?? []}
              showWorkspace
              empty={results.isPending ? 'Searching…' : 'No boards match your search.'}
            />
          </BoardSection>
        ) : (
          <>
            <BoardSection title="Favorites">
              <BoardGrid
                label="Favorite boards"
                boards={favorites.data?.items ?? []}
                showWorkspace
                empty="Star a board to keep it here."
              />
            </BoardSection>
            <BoardSection title="Recent boards">
              <BoardGrid
                label="Recent boards"
                boards={recent.data?.items ?? []}
                showWorkspace
                empty="No boards yet. Open a workspace to create one."
              />
            </BoardSection>
          </>
        )}
      </div>
    </section>
  );
}

function BoardSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}
