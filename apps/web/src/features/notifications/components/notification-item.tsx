import { ApiError } from '@board/api-client';
import type { Notification } from '@board/contracts';
import { Button } from '@board/ui/components/button';
import { cn } from '@board/ui/lib/utils';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { X } from 'lucide-react';
import { useState } from 'react';

import { boardKeys } from '~/features/boards/queries';
import { workspaceKeys } from '~/features/workspaces/queries';
import { apiErrorMessage } from '~/lib/api-errors';
import { boardsApi, notificationsApi, workspacesApi } from '~/services/api-client';

import { applyLocalRead } from '../cache';
import { notificationText } from './notification-text';
import { notificationKeys } from '../queries';

/** Accept failures that will not go away on retry: forbidden (e-mail mismatch), not found (revoked/used), gone, expired. */
const FINAL_ACCEPT_STATUSES: ReadonlySet<number> = new Set([403, 404, 410, 422]);

function relativeTime(iso: string): string {
  const seconds = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(iso).toLocaleDateString();
}

/** One row of the list: the body opens what the notification is about; invitations also offer Accept. */
export function NotificationItem({
  notification: n,
  onNavigate,
}: {
  notification: Notification;
  /** Called after the row navigated away, so the popover can close. */
  onNavigate: () => void;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  const markRead = useMutation({
    mutationFn: () => notificationsApi.markRead(n.id),
    onError: () => void qc.invalidateQueries({ queryKey: notificationKeys.all }),
  });
  const read = () => {
    if (n.read) return;
    applyLocalRead(qc, n.id);
    markRead.mutate();
  };
  const remove = useMutation({
    mutationFn: () => notificationsApi.remove(n.id),
    onSettled: () => void qc.invalidateQueries({ queryKey: notificationKeys.all }),
  });

  const accept = useMutation({
    mutationFn: async (): Promise<() => Promise<void>> => {
      if (n.type === 'BOARD_INVITATION') {
        const { boardId } = await boardsApi.acceptInvitationById(n.data.invitationId);
        // Joining may add a workspace (guest) as well as the board: refresh the cached lists first.
        await Promise.all([
          qc.invalidateQueries({ queryKey: boardKeys.all }),
          qc.invalidateQueries({ queryKey: workspaceKeys.all }),
        ]);
        return () => navigate({ to: '/boards/$boardId', params: { boardId } });
      }
      if (n.type === 'WORKSPACE_INVITATION') {
        const { workspaceId } = await workspacesApi.acceptInvitationById(n.data.invitationId);
        await qc.invalidateQueries({ queryKey: workspaceKeys.all });
        return () => navigate({ to: '/workspaces/$workspaceId', params: { workspaceId } });
      }
      throw new Error('Not an invitation');
    },
    onSuccess: async (go) => {
      read();
      onNavigate();
      await go();
    },
    onError: (e) => {
      setError(apiErrorMessage(e));
      // Only a definitive refusal (forbidden, gone, expired, mismatch) retires the item; network or 5xx errors keep it unread.
      if (e instanceof ApiError && FINAL_ACCEPT_STATUSES.has(e.status)) read();
    },
  });

  const open = async () => {
    read();
    switch (n.type) {
      case 'BOARD_PERMISSION_CHANGED':
        onNavigate();
        // A removed role may mean the board is no longer reachable; the route shows that itself.
        await navigate({ to: '/boards/$boardId', params: { boardId: n.data.boardId } });
        break;
      case 'USER_MENTION':
      case 'COMMENT_REPLY':
        onNavigate();
        await navigate({
          to: '/boards/$boardId',
          params: { boardId: n.data.boardId },
          search: { thread: n.data.threadId },
        });
        break;
      case 'BOARD_INVITATION':
      case 'WORKSPACE_INVITATION':
        // Invitations are answered with Accept; the body only marks them read.
        break;
    }
  };

  const isInvitation = n.type === 'BOARD_INVITATION' || n.type === 'WORKSPACE_INVITATION';

  return (
    <li
      data-testid="notification-item"
      data-read={n.read}
      className="group relative border-b last:border-b-0"
    >
      <div className="flex items-start gap-2 px-3 py-2.5 pr-9">
        <span
          aria-hidden
          className={cn(
            'mt-1.5 size-2 shrink-0 rounded-full',
            n.read ? 'bg-transparent' : 'bg-primary',
          )}
        />
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => void open()}
            className={cn(
              'block w-full rounded-sm text-left break-words focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
              !n.read && 'font-medium',
              isInvitation && 'cursor-default',
            )}
          >
            {notificationText(n)}
          </button>
          <p className="mt-0.5 text-xs text-muted-foreground">{relativeTime(n.createdAt)}</p>
          {isInvitation ? (
            <div className="mt-2">
              <Button size="sm" disabled={accept.isPending} onClick={() => accept.mutate()}>
                {accept.isPending ? 'Accepting…' : 'Accept'}
              </Button>
            </div>
          ) : null}
          {error ? (
            <p role="alert" className="mt-2 text-xs text-destructive">
              {error}
            </p>
          ) : null}
        </div>
      </div>
      <button
        type="button"
        onClick={() => remove.mutate()}
        aria-label="Delete notification"
        className="absolute top-2 right-2 rounded-sm p-0.5 text-muted-foreground opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <X className="size-4" aria-hidden />
      </button>
    </li>
  );
}
