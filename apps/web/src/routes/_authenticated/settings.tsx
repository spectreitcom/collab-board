import { createFileRoute, Link, Outlet } from '@tanstack/react-router';

export const Route = createFileRoute('/_authenticated/settings')({
  component: SettingsLayout,
});

const tabClass =
  'rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground data-[status=active]:bg-accent data-[status=active]:text-foreground';

function SettingsLayout() {
  return (
    <section className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <nav className="flex gap-1 border-b pb-2" aria-label="Settings">
        <Link to="/settings/profile" className={tabClass}>
          Profile
        </Link>
        <Link to="/settings/security" className={tabClass}>
          Security
        </Link>
      </nav>
      <Outlet />
    </section>
  );
}
