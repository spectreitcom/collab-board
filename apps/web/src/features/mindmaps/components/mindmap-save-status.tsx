import { AlertTriangle, Check, CloudOff, Loader2 } from 'lucide-react';

import { useSyncStore } from '~/lib/sync/sync-store';

/** Save state of the map (autosave with the offline queue), announced politely to screen readers. */
export function MindMapSaveStatus() {
  const status = useSyncStore((s) => s.status);
  const message = useSyncStore((s) => s.message);

  const [icon, label] = {
    saved: [<Check key="icon" className="size-3.5" aria-hidden />, 'Saved'],
    saving: [<Loader2 key="icon" className="size-3.5 animate-spin" aria-hidden />, 'Saving…'],
    retrying: [
      <CloudOff key="icon" className="size-3.5" aria-hidden />,
      'Offline – changes kept on this device',
    ],
    error: [<AlertTriangle key="icon" className="size-3.5" aria-hidden />, 'Error'],
  }[status];
  const tone =
    status === 'error'
      ? 'text-destructive'
      : status === 'retrying' || message
        ? 'text-amber-700 dark:text-amber-300'
        : 'text-muted-foreground';
  return (
    <span
      role="status"
      aria-live="polite"
      data-testid="save-status"
      data-status={status}
      title={message ?? undefined}
      className={`flex min-w-0 items-center gap-1 truncate text-xs ${tone}`}
    >
      {icon}
      {label}
      {message ? <span className="truncate">— {message}</span> : null}
    </span>
  );
}
