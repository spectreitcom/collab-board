import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@board/ui/components/card';
import { createFileRoute } from '@tanstack/react-router';

import { ProfileForm } from '~/features/auth/components/profile-form';

export const Route = createFileRoute('/_authenticated/settings/profile')({
  head: () => ({ meta: [{ title: 'Profile · Board' }] }),
  component: ProfilePage,
});

function ProfilePage() {
  const { user } = Route.useRouteContext();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Profile</CardTitle>
        <CardDescription>How other people see you on boards.</CardDescription>
      </CardHeader>
      <CardContent>
        <ProfileForm key={user.id} user={user} />
      </CardContent>
    </Card>
  );
}
