import type { Board } from '@board/contracts';
import { Link } from '@tanstack/react-router';
import { Archive, Link2, Lock, Network } from 'lucide-react';
import type { ReactNode } from 'react';

import { FavoriteButton } from './favorite-button';

const updatedFormat = new Intl.DateTimeFormat('en', { dateStyle: 'medium' });

/** Deterministic pastel tint per board until real thumbnails exist (Phase 9). */
function tint(id: string): string {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) % 360;
  return `oklch(0.94 0.04 ${hash})`;
}

export function BoardCard({
  board,
  showWorkspace = false,
}: {
  board: Board;
  showWorkspace?: boolean;
}) {
  return (
    <li className="group relative flex flex-col overflow-hidden rounded-xl border bg-card transition-shadow hover:shadow-md">
      <div className="aspect-[16/9] border-b" style={{ background: tint(board.id) }} aria-hidden>
        {board.thumbnailUrl ? (
          <img src={board.thumbnailUrl} alt="" className="size-full object-cover" />
        ) : null}
      </div>
      <div className="flex items-start gap-2 p-3">
        <div className="min-w-0 flex-1">
          <Link
            to="/boards/$boardId"
            params={{ boardId: board.id }}
            className="block truncate font-medium after:absolute after:inset-0 focus-visible:outline-none"
          >
            {board.name}
          </Link>
          <p className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
            {board.kind === 'MIND_MAP' ? (
              <Network className="size-3" aria-label="Mind map" />
            ) : null}
            {board.visibility === 'PRIVATE' ? (
              <Lock className="size-3" aria-label="Private" />
            ) : board.visibility === 'SHARED_LINK' ? (
              <Link2 className="size-3" aria-label="Shared by link" />
            ) : null}
            {board.status === 'ARCHIVED' ? (
              <Archive className="size-3" aria-label="Archived" />
            ) : null}
            {showWorkspace ? `${board.workspaceName} · ` : null}
            Updated {updatedFormat.format(new Date(board.updatedAt))}
          </p>
        </div>
        <FavoriteButton board={board} className="relative z-10 -mt-1 -mr-1" />
      </div>
    </li>
  );
}

export function BoardGrid({
  boards,
  empty,
  showWorkspace,
  label,
}: {
  boards: Board[];
  empty: ReactNode;
  showWorkspace?: boolean;
  label: string;
}) {
  if (boards.length === 0) {
    return (
      <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
        {empty}
      </div>
    );
  }
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-label={label}>
      {boards.map((board) => (
        <BoardCard key={board.id} board={board} showWorkspace={showWorkspace} />
      ))}
    </ul>
  );
}
