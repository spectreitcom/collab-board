import { cn } from '@board/ui/lib/utils';
import { MessageSquare } from 'lucide-react';

import { useCommentComposerStore } from '../composer-store';

/** Top-bar button that shows or hides the comments panel. */
export function CommentsPanelButton() {
  const open = useCommentComposerStore((s) => s.panelOpen);
  return (
    <button
      type="button"
      aria-pressed={open}
      onClick={() => useCommentComposerStore.getState().setPanelOpen(!open)}
      className={cn(
        'flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50',
        open && 'bg-accent text-foreground',
      )}
    >
      <MessageSquare className="size-4" aria-hidden />
      Comments
    </button>
  );
}
