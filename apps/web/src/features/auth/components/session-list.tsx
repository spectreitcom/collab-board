import { Button } from '@board/ui/components/button';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Monitor } from 'lucide-react';

import { usersApi } from '~/services/api-client';

import { useSignOut } from '../hooks';
import { userSessionsQueryOptions } from '../queries';

const dateFormat = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' });

/** Rough, privacy-friendly label for a user agent. */
function deviceLabel(userAgent: string | null): string {
  if (!userAgent) return 'Unknown device';
  const browser = /Firefox\//.test(userAgent)
    ? 'Firefox'
    : /Edg\//.test(userAgent)
      ? 'Edge'
      : /Chrome\//.test(userAgent)
        ? 'Chrome'
        : /Safari\//.test(userAgent)
          ? 'Safari'
          : 'Browser';
  const os = /Mac OS X/.test(userAgent)
    ? 'macOS'
    : /Windows/.test(userAgent)
      ? 'Windows'
      : /Android/.test(userAgent)
        ? 'Android'
        : /iPhone|iPad/.test(userAgent)
          ? 'iOS'
          : /Linux/.test(userAgent)
            ? 'Linux'
            : '';
  return os ? `${browser} on ${os}` : browser;
}

export function SessionList() {
  const queryClient = useQueryClient();
  const signOut = useSignOut();
  const { data, isPending, isError } = useQuery(userSessionsQueryOptions);
  const revoke = useMutation({
    mutationFn: (sessionId: string) => usersApi.revokeSession(sessionId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: userSessionsQueryOptions.queryKey }),
  });

  if (isPending) return <p className="text-sm text-muted-foreground">Loading sessions…</p>;
  if (isError) return <p className="text-sm text-destructive">Could not load sessions.</p>;

  return (
    <ul className="divide-y rounded-lg border" aria-label="Active sessions">
      {data.items.map((session) => (
        <li key={session.id} className="flex items-center gap-4 p-4">
          <Monitor className="size-5 shrink-0 text-muted-foreground" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">
              {deviceLabel(session.userAgent)}
              {session.current ? (
                <span className="ml-2 text-xs text-primary">This device</span>
              ) : null}
            </p>
            <p className="text-xs text-muted-foreground">
              {session.ipAddress ?? 'Unknown IP'} · last active{' '}
              {dateFormat.format(new Date(session.lastUsedAt))}
            </p>
          </div>
          {session.current ? (
            <Button variant="outline" size="sm" onClick={() => void signOut()}>
              Sign out
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              disabled={revoke.isPending && revoke.variables === session.id}
              onClick={() => revoke.mutate(session.id)}
            >
              Revoke
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
