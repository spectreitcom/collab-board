import { Loader2, X } from 'lucide-react';

import { useMediaStore } from '../../stores';

/** Uploads and link previews in progress, and failures until dismissed. */
export function MediaStatus() {
  const tasks = useMediaStore((s) => s.tasks);
  if (tasks.length === 0) return null;
  return (
    <ul aria-label="Uploads" className="grid w-72 gap-1.5">
      {tasks.map((task) => (
        <li
          key={task.id}
          role={task.status === 'error' ? 'alert' : 'status'}
          className="flex items-start gap-2 rounded-lg border bg-background px-3 py-2 text-sm shadow-sm"
        >
          {task.status === 'running' ? (
            <Loader2
              className="mt-0.5 size-4 shrink-0 animate-spin text-muted-foreground"
              aria-hidden
            />
          ) : null}
          <span className="min-w-0 flex-1">
            {task.status === 'error' ? (
              <>
                <span className="block font-medium text-destructive">Could not add the file</span>
                <span className="text-muted-foreground">{task.message}</span>
              </>
            ) : (
              task.label
            )}
          </span>
          {task.status === 'error' ? (
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => useMediaStore.getState().dismiss(task.id)}
              className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-accent"
            >
              <X className="size-4" aria-hidden />
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
