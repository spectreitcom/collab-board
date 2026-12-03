import { Download, Ellipsis, Expand, Focus, Shrink } from 'lucide-react';
import { type ReactNode, type Ref, useEffect, useId, useRef, useState } from 'react';

import { useMindMapStore } from '../stores/mindmap-store';
import { MindMapExportDialog } from './export-dialog';

const ITEM_CLASS =
  'flex h-8 w-full items-center gap-2 rounded-md px-2 text-left outline-none hover:bg-accent focus-visible:bg-accent disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:text-muted-foreground';

function MenuItem({
  itemRef,
  icon,
  disabled,
  onSelect,
  children,
}: {
  itemRef?: Ref<HTMLButtonElement>;
  icon: ReactNode;
  disabled?: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <button
      ref={itemRef}
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onSelect}
      className={ITEM_CLASS}
    >
      {icon}
      {children}
    </button>
  );
}

/**
 * The toolbar's `⋯` menu (spec "Screen sketch"): `Export…` opens the export dialog; `Focus on topic` / `Exit focus`
 * and `Zen mode` (MM4). Available on read-only maps. Closes on Escape (focus returns to the button), on a click
 * outside and after choosing an item; ↑ / ↓ move between the items.
 */
export function MindMapMoreMenu({ boardName }: { boardName: string }) {
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const firstItemRef = useRef<HTMLButtonElement>(null);
  const primary = useMindMapStore((s) => s.primary);
  const focusId = useMindMapStore((s) => s.focusId);
  const rootId = useMindMapStore((s) => s.session?.boardId ?? null);
  const canFocus = primary !== null && primary !== rootId && primary !== focusId;
  const choose = (action: () => void) => () => {
    setOpen(false);
    action();
  };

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
        if (!open) return;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          const items = [
            ...(rootRef.current?.querySelectorAll<HTMLButtonElement>(
              '[role="menuitem"]:not(:disabled)',
            ) ?? []),
          ];
          const index = items.indexOf(document.activeElement as HTMLButtonElement);
          const step = event.key === 'ArrowDown' ? 1 : -1;
          items[(index + step + items.length) % items.length]?.focus();
          event.preventDefault();
          return;
        }
        if (event.key !== 'Escape') return;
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
          <MenuItem
            itemRef={firstItemRef}
            icon={<Download aria-hidden />}
            onSelect={choose(() => setExportOpen(true))}
          >
            Export…
          </MenuItem>
          <MenuItem
            icon={<Focus aria-hidden />}
            disabled={!canFocus}
            onSelect={choose(
              () => primary !== null && useMindMapStore.getState().enterFocus(primary),
            )}
          >
            Focus on topic
          </MenuItem>
          {focusId !== null ? (
            <MenuItem
              icon={<Shrink aria-hidden />}
              onSelect={choose(() => useMindMapStore.getState().exitFocus())}
            >
              Exit focus
            </MenuItem>
          ) : null}
          <MenuItem
            icon={<Expand aria-hidden />}
            onSelect={choose(() => useMindMapStore.getState().setZen(true))}
          >
            Zen mode
          </MenuItem>
        </div>
      ) : null}
      <MindMapExportDialog
        boardName={boardName}
        open={exportOpen}
        onOpenChange={setExportOpen}
        // The dialog opened from a menu item that is gone by then: the focus goes back to the More button.
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          triggerRef.current?.focus();
        }}
      />
    </div>
  );
}
