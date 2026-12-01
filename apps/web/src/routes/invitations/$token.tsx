import { Button } from '@board/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader } from '@board/ui/components/card';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router';

import { workspaceKeys } from '~/features/workspaces/queries';
import { apiErrorMessage } from '~/lib/api-errors';
import { workspacesApi } from '~/services/api-client';

export const Route = createFileRoute('/invitations/$token')({
  beforeLoad: ({ context, location }) => {
    if (!context.user) throw redirect({ to: '/login', search: { redirect: location.href } });
    return { user: context.user };
  },
  head: () => ({ meta: [{ title: 'Join workspace · Board' }] }),
  component: AcceptInvitationPage,
});

function AcceptInvitationPage() {
  const { token } = Route.useParams();
  const { user } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const accept = useMutation({
    mutationFn: () => workspacesApi.acceptInvitation(token),
    onSuccess: async ({ workspaceId }) => {
      await queryClient.invalidateQueries({ queryKey: workspaceKeys.all });
      await navigate({ to: '/workspaces/$workspaceId', params: { workspaceId } });
    },
  });

  return (
    <section className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-4 py-12">
      <Card>
        <CardHeader>
          <h1 className="text-xl leading-none font-semibold tracking-tight">Join a workspace</h1>
          <CardDescription>
            You are signed in as {user.email}. The invitation must have been sent to this address.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          {accept.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {apiErrorMessage(accept.error)}
            </p>
          ) : null}
          <Button onClick={() => accept.mutate()} disabled={accept.isPending}>
            {accept.isPending ? 'Joining…' : 'Accept invitation'}
          </Button>
        </CardContent>
      </Card>
    </section>
  );
}
