import { Download, Ellipsis } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';

import { MindMapExportDialog } from './export-dialog';

/**
 * The toolbar's `⋯` menu (spec "Screen sketch"): `Export…` opens the export dialog. Available on read-only maps.
 * Closes on Escape (focus returns to the button), on a click outside and after choosing an item.
 */
export function MindMapMoreMenu({ boardName }: { boardName: string }) {
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const firstItemRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    firstItemRef.current?.focus();
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  return (
    <div
      ref={rootRef}
      className="relative"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label="More"
        title="More"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
        className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <Ellipsis className="size-4" aria-hidden />
      </button>
      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label="More"
          className="absolute top-full right-0 z-50 mt-1 min-w-40 rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-md"
        >
          <button
            ref={firstItemRef}
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              setExportOpen(true);
            }}
            className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left outline-none hover:bg-accent focus-visible:bg-accent [&_svg]:size-4 [&_svg]:text-muted-foreground"
          >
            <Download aria-hidden />
            Export…
          </button>
        </div>
      ) : null}
      <MindMapExportDialog boardName={boardName} open={exportOpen} onOpenChange={setExportOpen} />
    </div>
  );
}
