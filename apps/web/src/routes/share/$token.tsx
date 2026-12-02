import { Button } from '@board/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader } from '@board/ui/components/card';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router';

import { isStrongerRole, ROLE_LABEL } from '~/features/boards/components/roles';
import { boardKeys } from '~/features/boards/queries';
import { workspaceKeys } from '~/features/workspaces/queries';
import { apiErrorMessage } from '~/lib/api-errors';
import { boardsApi } from '~/services/api-client';

export const Route = createFileRoute('/share/$token')({
  beforeLoad: ({ context, location }) => {
    // MVP share links require authenticated users (spec 12).
    if (!context.user) throw redirect({ to: '/login', search: { redirect: location.href } });
    return { user: context.user };
  },
  head: () => ({ meta: [{ title: 'Shared board · Board' }] }),
  component: ShareLinkPage,
});

const dateFormat = new Intl.DateTimeFormat('en', { dateStyle: 'medium' });

function ShareLinkPage() {
  const { token } = Route.useParams();
  const { user } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const preview = useQuery({
    queryKey: ['share-links', token],
    queryFn: () => boardsApi.shareLinkPreview(token),
    retry: false,
  });
  const join = useMutation({
    mutationFn: () => boardsApi.joinViaShareLink(token),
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
          <h1 className="text-xl leading-none font-semibold tracking-tight">
            {preview.data ? preview.data.boardName : 'Shared board'}
          </h1>
          <CardDescription>
            {preview.data
              ? `This link gives ${ROLE_LABEL[preview.data.role].toLowerCase()} access${
                  preview.data.expiresAt
                    ? ` until ${dateFormat.format(new Date(preview.data.expiresAt))}`
                    : ''
                }. You are signed in as ${user.email}.`
              : `You are signed in as ${user.email}.`}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          {preview.isPending ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
          {preview.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {apiErrorMessage(preview.error)}
            </p>
          ) : null}
          {join.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {apiErrorMessage(join.error)}
            </p>
          ) : null}
          {preview.data?.currentRole ? (
            <>
              <p className="text-sm text-muted-foreground">
                You already have access as {ROLE_LABEL[preview.data.currentRole].toLowerCase()}.
              </p>
              {isStrongerRole(preview.data.role, preview.data.currentRole) ? (
                <Button onClick={() => join.mutate()} disabled={join.isPending}>
                  Join as {ROLE_LABEL[preview.data.role].toLowerCase()}
                </Button>
              ) : (
                <Button asChild>
                  <Link to="/boards/$boardId" params={{ boardId: preview.data.boardId }}>
                    Open board
                  </Link>
                </Button>
              )}
            </>
          ) : preview.data ? (
            <Button onClick={() => join.mutate()} disabled={join.isPending}>
              {join.isPending ? 'Joining…' : 'Join board'}
            </Button>
          ) : null}
        </CardContent>
      </Card>
    </section>
  );
}
