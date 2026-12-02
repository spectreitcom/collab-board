import { AlertTriangle, Check, CloudOff, Loader2 } from 'lucide-react';

import { useSyncStore } from '../../stores';

/** Save state of the board content (autosave), announced politely to screen readers. */
export function SaveStatus() {
  const status = useSyncStore((s) => s.status);
  const message = useSyncStore((s) => s.message);

  let content;
  switch (status) {
    case 'saving':
      content = (
        <>
          <Loader2 className="size-3.5 animate-spin" aria-hidden />
          Saving…
        </>
      );
      break;
    case 'retrying':
      content = (
        <>
          <CloudOff className="size-3.5" aria-hidden />
          Offline — changes will be saved when the connection is back
        </>
      );
      break;
    case 'error':
      content = (
        <>
          <AlertTriangle className="size-3.5" aria-hidden />
          {message ?? 'Some changes could not be saved'}
        </>
      );
      break;
    case 'saved':
      content = (
        <>
          <Check className="size-3.5" aria-hidden />
          {message ?? 'All changes saved'}
        </>
      );
      break;
  }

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
      className={`flex min-w-0 items-center gap-1 truncate text-xs ${tone}`}
    >
      {content}
    </span>
  );
}
