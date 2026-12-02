import { useHistoryStore } from '../../history/history-store';

/** Explains why an undo or redo was refused (another user changed the elements meanwhile). */
export function HistoryNotice() {
  const notice = useHistoryStore((s) => s.notice);
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
      <p
        role="status"
        data-testid="history-notice"
        className={
          notice ? 'rounded-md bg-foreground px-3 py-1.5 text-xs text-background shadow' : 'sr-only'
        }
      >
        {notice ?? ''}
      </p>
    </div>
  );
}
