import type { CommentThread } from '@board/contracts';
import { cn } from '@board/ui/lib/utils';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useMemo } from 'react';

import { useCanvasStore } from '~/features/canvas/stores';
import { relativeTime } from '~/lib/relative-time';

import { type ThreadFilter, useCommentComposerStore } from '../composer-store';
import { focusThread } from '../focus-thread';
import { pinPosition } from '../pin-position';
import { commentThreadsQuery } from '../queries';
import { filterThreads, lastActivity, plainText } from '../threads';

const FILTERS: readonly { value: ThreadFilter; label: string; empty: string }[] = [
  { value: 'OPEN', label: 'Open', empty: 'No open comments.' },
  { value: 'RESOLVED', label: 'Resolved', empty: 'No resolved comments.' },
  { value: 'ALL', label: 'All', empty: 'No comments yet.' },
];

/** Right sidebar listing the board's threads (spec 8.3); clicking one focuses its pin and opens the thread. */
export function CommentsPanel({ boardId }: { boardId: string }) {
  const query = useQuery(commentThreadsQuery(boardId));
  const filter = useCommentComposerStore((s) => s.filter);
  const openThreadId = useCommentComposerStore((s) => s.openThreadId);
  const elements = useCanvasStore((s) => s.elements);
  const elementsById = useMemo(() => new Map(Object.entries(elements)), [elements]);
  const threads = useMemo(
    () => filterThreads(query.data?.items ?? [], filter),
    [query.data, filter],
  );
  const current = FILTERS.find((f) => f.value === filter) ?? FILTERS[0]!;

  return (
    <aside
      aria-label="Comments"
      className="flex w-80 shrink-0 flex-col border-l bg-background"
      data-testid="comments-panel"
    >
      <div className="flex h-11 items-center justify-between gap-2 border-b px-3">
        <h2 className="text-sm font-semibold">Comments</h2>
        <button
          type="button"
          aria-label="Close comments"
          onClick={() => useCommentComposerStore.getState().setPanelOpen(false)}
          className="grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
      <div
        role="radiogroup"
        aria-label="Filter"
        className="m-3 grid grid-cols-3 gap-1 rounded-md bg-muted p-1 text-xs"
      >
        {FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            role="radio"
            aria-checked={filter === f.value}
            onClick={() => useCommentComposerStore.getState().setFilter(f.value)}
            className={cn(
              'rounded px-2 py-1 font-medium text-muted-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
              filter === f.value && 'bg-background text-foreground shadow-sm',
            )}
          >
            {f.label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {query.isPending ? (
          <p className="px-2 py-4 text-sm text-muted-foreground">Loading comments…</p>
        ) : query.isError ? (
          <p role="alert" className="px-2 py-4 text-sm text-destructive">
            Comments could not be loaded.
          </p>
        ) : threads.length === 0 ? (
          <p className="px-2 py-4 text-sm text-muted-foreground">{current.empty}</p>
        ) : (
          <ul className="grid gap-1">
            {threads.map((thread) => (
              <li key={thread.id}>
                <ThreadRow
                  thread={thread}
                  detached={pinPosition(thread, elementsById).detached}
                  active={thread.id === openThreadId}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}

function ThreadRow({
  thread,
  detached,
  active,
}: {
  thread: CommentThread;
  detached: boolean;
  active: boolean;
}) {
  const first = thread.comments[0];
  const replies = Math.max(thread.comments.length - 1, 0);
  const author = thread.createdBy.displayName;
  return (
    <button
      type="button"
      data-thread-id={thread.id}
      aria-label={`Thread by ${author}`}
      aria-current={active || undefined}
      onClick={() => focusThread(thread)}
      className={cn(
        'grid w-full gap-1 rounded-md px-2 py-2 text-left text-sm outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50',
        active && 'bg-accent',
      )}
    >
      <span className="flex items-center gap-2 text-xs">
        <span className="truncate font-medium">{author}</span>
        <span className="shrink-0 text-muted-foreground">
          {relativeTime(new Date(lastActivity(thread)).toISOString())}
        </span>
        {thread.status === 'RESOLVED' ? (
          <span className="ml-auto shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
            Resolved
          </span>
        ) : null}
        {detached ? (
          <span
            className={cn(
              'shrink-0 rounded-full border border-dashed px-1.5 py-0.5 text-[10px] text-muted-foreground',
              thread.status !== 'RESOLVED' && 'ml-auto',
            )}
            title="The element of this comment was deleted"
          >
            Detached
          </span>
        ) : null}
      </span>
      <span className={cn('line-clamp-2 break-words', first?.deleted && 'text-muted-foreground')}>
        {!first || first.deleted ? 'Comment deleted' : plainText(first.body, first.mentions)}
      </span>
      {replies > 0 ? (
        <span className="text-xs text-muted-foreground">
          {replies === 1 ? '1 reply' : `${replies} replies`}
        </span>
      ) : null}
    </button>
  );
}
