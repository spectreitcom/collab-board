import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/_authenticated/dashboard')({
  head: () => ({ meta: [{ title: 'Dashboard · Board' }] }),
  component: DashboardPage,
});

function DashboardPage() {
  const { user } = Route.useRouteContext();
  return (
    <section className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-10">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Welcome, {user.displayName}</h1>
        <p className="text-muted-foreground">Your workspaces and boards will appear here.</p>
      </div>
      <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
        Workspaces and boards are delivered in Phase 3.
      </div>
    </section>
  );
}
