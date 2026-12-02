import { Button } from '@board/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader } from '@board/ui/components/card';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router';

import { boardKeys } from '~/features/boards/queries';
import { workspaceKeys } from '~/features/workspaces/queries';
import { apiErrorMessage } from '~/lib/api-errors';
import { boardsApi } from '~/services/api-client';

export const Route = createFileRoute('/board-invitations/$token')({
  beforeLoad: ({ context, location }) => {
    if (!context.user) throw redirect({ to: '/login', search: { redirect: location.href } });
    return { user: context.user };
  },
  head: () => ({ meta: [{ title: 'Join board · Board' }] }),
  component: AcceptBoardInvitationPage,
});

/** Accepting a board invitation (spec 12): the board opens right away. */
function AcceptBoardInvitationPage() {
  const { token } = Route.useParams();
  const { user } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const accept = useMutation({
    mutationFn: () => boardsApi.acceptInvitation(token),
    onSuccess: async ({ boardId }) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: boardKeys.all }),
        queryClient.invalidateQueries({ queryKey: workspaceKeys.all }),
      ]);
      await navigate({ to: '/boards/$boardId', params: { boardId } });
    },
  });

  return (
    <section className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-4 py-12">
      <Card>
        <CardHeader>
          <h1 className="text-xl leading-none font-semibold tracking-tight">Join a board</h1>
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
