import { createFileRoute, Link, redirect } from '@tanstack/react-router';

import { AuthLayout } from '~/components/layouts/auth-layout';
import { RegisterForm } from '~/features/auth/components/register-form';
import { safeRedirect } from '~/lib/safe-redirect';

export const Route = createFileRoute('/register')({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } =>
    typeof search.redirect === 'string' ? { redirect: search.redirect } : {},
  beforeLoad: ({ context, search }) => {
    if (context.user) throw redirect({ href: safeRedirect(search.redirect) });
  },
  head: () => ({ meta: [{ title: 'Create account · Board' }] }),
  component: RegisterPage,
});

function RegisterPage() {
  const { redirect: target } = Route.useSearch();
  return (
    <AuthLayout
      title="Create your account"
      description="Start sketching ideas with your team."
      footer={
        <>
          Already have an account?{' '}
          <Link
            to="/login"
            search={target ? { redirect: target } : {}}
            className="text-primary underline-offset-4 hover:underline"
          >
            Sign in
          </Link>
        </>
      }
    >
      <RegisterForm redirect={target} />
    </AuthLayout>
  );
}
