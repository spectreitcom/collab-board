import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';

import { MembersPanel } from '~/features/workspaces/components/members-panel';
import { workspaceQuery } from '~/features/workspaces/queries';

export const Route = createFileRoute('/_authenticated/workspaces/$workspaceId/members')({
  component: MembersPage,
});

function MembersPage() {
  const { workspaceId } = Route.useParams();
  const { user } = Route.useRouteContext();
  const { data: workspace } = useSuspenseQuery(workspaceQuery(workspaceId));
  return <MembersPanel workspace={workspace} currentUserId={user.id} />;
}
