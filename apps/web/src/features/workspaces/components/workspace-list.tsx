import type { Workspace } from '@board/contracts';
import { Link } from '@tanstack/react-router';
import { Users } from 'lucide-react';

const ROLE_LABEL = { OWNER: 'Owner', ADMIN: 'Admin', MEMBER: 'Member', GUEST: 'Guest' } as const;

export function WorkspaceList({ workspaces }: { workspaces: Workspace[] }) {
  return (
    <ul className="grid gap-1" aria-label="Workspaces">
      {workspaces.map((workspace) => (
        <li key={workspace.id}>
          <Link
            to="/workspaces/$workspaceId"
            params={{ workspaceId: workspace.id }}
            className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm hover:bg-accent data-[status=active]:bg-accent"
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-md bg-primary/10 font-semibold text-primary">
              {workspace.name.slice(0, 1).toUpperCase()}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{workspace.name}</span>
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <Users className="size-3" aria-hidden />
                {workspace.memberCount} · {ROLE_LABEL[workspace.role]}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
