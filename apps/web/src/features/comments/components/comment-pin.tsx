import type { CommentThread } from '@board/contracts';
import { cn } from '@board/ui/lib/utils';

/** Up to two initials of a display name. */
function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0]!, words[words.length - 1]!] : words;
  return letters.map((word) => [...word][0]!.toUpperCase()).join('') || '?';
}

export interface CommentPinProps {
  thread: CommentThread;
  /** Screen position (pixels, relative to the overlay) of the point the pin marks. */
  position: { x: number; y: number };
  detached: boolean;
  active: boolean;
  onOpen: (threadId: string) => void;
}

/**
 * A thread's pin: a 28 px circle with the creator's initials whose sharp bottom-left corner marks the spot, plus a
 * badge with the number of replies. A pin whose element was deleted has a dashed border.
 */
export function CommentPin({ thread, position, detached, active, onOpen }: CommentPinProps) {
  const replies = Math.max(thread.comments.length - 1, 0);
  const author = thread.createdBy.displayName;
  const label = [
    `Comment thread by ${author}`,
    replies > 0 ? `${replies} ${replies === 1 ? 'reply' : 'replies'}` : null,
    detached ? 'element deleted' : null,
    thread.status === 'RESOLVED' ? 'resolved' : null,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <button
      type="button"
      data-testid={`comment-pin-${thread.id}`}
      aria-label={label}
      aria-pressed={active}
      title={detached ? 'Element deleted' : `Comment by ${author}`}
      // The pin is not a canvas gesture: it never reaches the stage or starts a composer.
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        onOpen(thread.id);
      }}
      style={{ left: position.x, top: position.y }}
      className={cn(
        'pointer-events-auto absolute grid size-7 -translate-y-full place-items-center rounded-full rounded-bl-none border-2 bg-background text-[11px] font-semibold text-foreground shadow-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
        detached ? 'border-dashed border-muted-foreground' : 'border-primary',
        thread.status === 'RESOLVED' && 'opacity-60',
        active && 'bg-primary text-primary-foreground',
      )}
    >
      {initials(author)}
      {replies > 0 ? (
        <span
          data-testid={`comment-reply-count-${thread.id}`}
          className="absolute -top-1.5 -right-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] leading-none text-primary-foreground"
        >
          {replies > 99 ? '99+' : replies}
        </span>
      ) : null}
    </button>
  );
}
