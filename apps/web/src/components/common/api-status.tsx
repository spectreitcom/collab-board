import { useQuery } from '@tanstack/react-query';
import { cn } from '@board/ui/lib/utils';

import { healthQueryOptions } from '~/services/health';

type Status = 'checking' | 'operational' | 'unavailable';

const LABELS: Record<Status, string> = {
  checking: 'Checking API…',
  operational: 'API operational',
  unavailable: 'API unavailable',
};

const DOT: Record<Status, string> = {
  checking: 'bg-muted-foreground animate-pulse',
  operational: 'bg-emerald-500',
  unavailable: 'bg-destructive',
};

/** Live backend readiness indicator (fetched in the browser, not during SSR). */
export function ApiStatus() {
  const { data, isPending, isError } = useQuery(healthQueryOptions);
  const status: Status = isPending
    ? 'checking'
    : !isError && data.status === 'ok'
      ? 'operational'
      : 'unavailable';

  return (
    <span
      role="status"
      data-status={status}
      className="inline-flex items-center gap-2 self-start rounded-full border px-3 py-1 text-xs text-muted-foreground"
    >
      <span aria-hidden className={cn('size-2 rounded-full', DOT[status])} />
      {LABELS[status]}
    </span>
  );
}
