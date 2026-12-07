import { cn } from '@board/ui/lib/utils';
import { MessageCircle, MessageCircleOff } from 'lucide-react';

/** The view controls' "Show comments" switch: hides or shows every comment pin. */
export function ShowCommentsToggle({
  show,
  onChange,
}: {
  show: boolean;
  onChange: (show: boolean) => void;
}) {
  const Icon = show ? MessageCircle : MessageCircleOff;
  return (
    <button
      type="button"
      // Mouse clicks keep focus on the canvas, so Space still pans afterwards.
      onPointerDown={(event) => event.preventDefault()}
      className={cn(
        'grid size-8 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50',
        show && 'text-primary',
      )}
      aria-label="Show comments"
      aria-pressed={show}
      title={show ? 'Hide comments' : 'Show comments'}
      onClick={() => onChange(!show)}
    >
      <Icon className="size-4" aria-hidden />
    </button>
  );
}
