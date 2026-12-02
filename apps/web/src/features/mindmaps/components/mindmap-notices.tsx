import { Button } from '@board/ui/components/button';

import { useMindMapHistoryStore } from '../history/connect-mindmap-history';

export interface MindMapConflict {
  message: string;
  /** The user's titles that could not be saved, so they can be copied. */
  lostText?: string;
}

/**
 * Notices over the map: why an undo/redo was refused, and changes the server did not keep (others changed the same
 * topics, or the changes were rejected) with the user's lost titles to copy.
 */
export function MindMapNotices({
  conflict,
  onDismissConflict,
}: {
  conflict: MindMapConflict | null;
  onDismissConflict: () => void;
}) {
  const historyNotice = useMindMapHistoryStore((s) => s.notice);
  return (
    <>
      <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
        <p
          role="status"
          data-testid="history-notice"
          className={
            historyNotice
              ? 'rounded-md bg-foreground px-3 py-1.5 text-xs text-background shadow'
              : 'sr-only'
          }
        >
          {historyNotice ?? ''}
        </p>
      </div>
      {conflict ? (
        <div
          role="alert"
          data-testid="conflict-notice"
          className="absolute top-3 left-1/2 grid w-96 max-w-[calc(100%-1.5rem)] -translate-x-1/2 gap-2 rounded-lg border bg-background p-3 text-sm shadow-lg"
        >
          <p>{conflict.message}</p>
          {conflict.lostText ? (
            <>
              <p className="text-xs text-muted-foreground">Your text that was not saved:</p>
              <textarea
                readOnly
                aria-label="Text that was not saved"
                value={conflict.lostText}
                rows={Math.min(6, conflict.lostText.split('\n').length)}
                className="w-full resize-none rounded border bg-muted p-2 font-mono text-xs"
              />
            </>
          ) : null}
          <div className="flex justify-end">
            <Button size="sm" variant="outline" onClick={onDismissConflict}>
              Dismiss
            </Button>
          </div>
        </div>
      ) : null}
    </>
  );
}
