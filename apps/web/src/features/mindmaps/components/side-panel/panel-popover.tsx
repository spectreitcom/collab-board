import { X } from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';

/**
 * A small editor card over the side panel (labels, hyperlink). Escape or a press outside closes it; focus moves into
 * it when it opens. `onCancel` (default `onClose`) is called for Escape, which discards drafts.
 */
export function PanelPopover({
  title,
  onClose,
  onCancel = onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  onCancel?: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef(onClose);
  useEffect(() => {
    latest.current = onClose;
  });
  useEffect(() => {
    const element = ref.current;
    (element?.querySelector('input') ?? element?.querySelector('button'))?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !element?.contains(event.target)) latest.current();
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, []);

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={title}
      className="absolute inset-x-2 top-12 z-10 flex flex-col gap-2 rounded-lg border bg-popover p-3 text-popover-foreground shadow-lg"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">{title}</h3>
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
      {children}
    </div>
  );
}
