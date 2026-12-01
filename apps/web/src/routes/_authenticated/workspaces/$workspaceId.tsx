import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link, notFound, Outlet } from '@tanstack/react-router';

import { workspaceQuery } from '~/features/workspaces/queries';
import { isNotFound } from '~/lib/api-errors';

export const Route = createFileRoute('/_authenticated/workspaces/$workspaceId')({
  loader: async ({ context, params }) => {
    try {
      return await context.queryClient.ensureQueryData(workspaceQuery(params.workspaceId));
    } catch (error) {
      if (isNotFound(error)) throw notFound();
      throw error;
    }
  },
  head: ({ loaderData }) => ({ meta: [{ title: `${loaderData?.name ?? 'Workspace'} · Board` }] }),
  component: WorkspaceLayout,
});

const tabClass =
  'rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground data-[status=active]:bg-accent data-[status=active]:text-foreground';

function WorkspaceLayout() {
  const { workspaceId } = Route.useParams();
  const { data: workspace } = useSuspenseQuery(workspaceQuery(workspaceId));
  return (
    <section className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-10">
      <div>
        <Link to="/dashboard" className="text-sm text-muted-foreground hover:underline">
          ← All workspaces
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{workspace.name}</h1>
      </div>
      <nav className="flex gap-1 border-b pb-2" aria-label="Workspace">
        <Link
          to="/workspaces/$workspaceId"
          params={{ workspaceId }}
          activeOptions={{ exact: true }}
          className={tabClass}
        >
          Boards
        </Link>
        {workspace.role !== 'GUEST' ? (
          <Link to="/workspaces/$workspaceId/members" params={{ workspaceId }} className={tabClass}>
            Members
          </Link>
        ) : null}
        <Link to="/workspaces/$workspaceId/settings" params={{ workspaceId }} className={tabClass}>
          Settings
        </Link>
      </nav>
      <Outlet />
    </section>
  );
}
