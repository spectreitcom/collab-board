import { Input } from '@board/ui/components/input';
import { Label } from '@board/ui/components/label';
import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useDeferredValue, useState } from 'react';

import { BoardGrid } from '~/features/boards/components/board-card';
import { CreateBoardDialog } from '~/features/boards/components/create-board-dialog';
import { workspaceBoardsQuery } from '~/features/boards/queries';
import { workspaceQuery } from '~/features/workspaces/queries';

export const Route = createFileRoute('/_authenticated/workspaces/$workspaceId/')({
  loader: ({ context, params }) =>
    context.queryClient.ensureQueryData(workspaceBoardsQuery(params.workspaceId)),
  component: WorkspaceBoardsPage,
});

function WorkspaceBoardsPage() {
  const { workspaceId } = Route.useParams();
  const { data: workspace } = useSuspenseQuery(workspaceQuery(workspaceId));
  const [search, setSearch] = useState('');
  const [archived, setArchived] = useState(false);
  const query = useDeferredValue(search.trim());
  const boards = useQuery(
    workspaceBoardsQuery(workspaceId, {
      query: query || undefined,
      status: archived ? 'ARCHIVED' : undefined,
    }),
  );

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Input
          type="search"
          aria-label="Search boards in this workspace"
          placeholder="Search boards"
          className="max-w-xs"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Label className="font-normal text-muted-foreground">
          <input
            type="checkbox"
            checked={archived}
            onChange={(event) => setArchived(event.target.checked)}
          />
          Show archived
        </Label>
        <div className="ml-auto">
          {workspace.role !== 'GUEST' ? <CreateBoardDialog workspaceId={workspaceId} /> : null}
        </div>
      </div>
      <BoardGrid
        label="Boards"
        boards={boards.data?.items ?? []}
        empty={
          boards.isPending
            ? 'Loading boards…'
            : archived
              ? 'No archived boards.'
              : query
                ? 'No boards match your search.'
                : 'No boards yet. Create the first one.'
        }
      />
    </div>
  );
}
