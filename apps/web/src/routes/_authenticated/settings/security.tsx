import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@board/ui/components/card';
import { createFileRoute } from '@tanstack/react-router';

import { ChangePasswordForm } from '~/features/auth/components/change-password-form';
import { SessionList } from '~/features/auth/components/session-list';

export const Route = createFileRoute('/_authenticated/settings/security')({
  head: () => ({ meta: [{ title: 'Security · Board' }] }),
  component: SecurityPage,
});

function SecurityPage() {
  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Password</CardTitle>
          <CardDescription>Changing your password signs out all other devices.</CardDescription>
        </CardHeader>
        <CardContent>
          <ChangePasswordForm />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Active sessions</CardTitle>
          <CardDescription>Devices currently signed in to your account.</CardDescription>
        </CardHeader>
        <CardContent>
          <SessionList />
        </CardContent>
      </Card>
    </div>
  );
}
