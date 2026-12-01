import { createFileRoute, Outlet, redirect } from '@tanstack/react-router';

/** Guard for every signed-in page. The API enforces authorization; this only improves navigation. */
export const Route = createFileRoute('/_authenticated')({
  beforeLoad: ({ context, location }) => {
    if (!context.user) {
      throw redirect({ to: '/login', search: { redirect: location.href } });
    }
    return { user: context.user };
  },
  component: Outlet,
});
