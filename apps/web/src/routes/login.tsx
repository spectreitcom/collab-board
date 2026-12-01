import { createFileRoute, Link, redirect } from '@tanstack/react-router';

import { AuthLayout } from '~/components/layouts/auth-layout';
import { LoginForm } from '~/features/auth/components/login-form';
import { safeRedirect } from '~/lib/safe-redirect';

export const Route = createFileRoute('/login')({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } =>
    typeof search.redirect === 'string' ? { redirect: search.redirect } : {},
  beforeLoad: ({ context, search }) => {
    if (context.user) throw redirect({ href: safeRedirect(search.redirect) });
  },
  head: () => ({ meta: [{ title: 'Sign in · Board' }] }),
  component: LoginPage,
});

function LoginPage() {
  const { redirect: target } = Route.useSearch();
  return (
    <AuthLayout
      title="Sign in"
      description="Welcome back. Sign in to your boards."
      footer={
        <>
          New to Board?{' '}
          <Link
            to="/register"
            search={target ? { redirect: target } : {}}
            className="text-primary underline-offset-4 hover:underline"
          >
            Create an account
          </Link>
        </>
      }
    >
      <LoginForm redirect={target} />
    </AuthLayout>
  );
}
