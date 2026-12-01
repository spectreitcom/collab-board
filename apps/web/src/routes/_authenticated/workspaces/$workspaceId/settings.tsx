import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';

import { WorkspaceSettings } from '~/features/workspaces/components/workspace-settings';
import { workspaceQuery } from '~/features/workspaces/queries';

export const Route = createFileRoute('/_authenticated/workspaces/$workspaceId/settings')({
  component: SettingsPage,
});

function SettingsPage() {
  const { workspaceId } = Route.useParams();
  const { user } = Route.useRouteContext();
  const { data: workspace } = useSuspenseQuery(workspaceQuery(workspaceId));
  return <WorkspaceSettings workspace={workspace} currentUserId={user.id} />;
}
