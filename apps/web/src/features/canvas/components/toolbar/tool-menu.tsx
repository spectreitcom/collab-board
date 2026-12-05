import { cn } from '@board/ui/lib/utils';
import {
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';

import { setTool } from '../../model/editor-commands';
import { type ToolId, useCanvasStore, useToolStore } from '../../stores';

/** Mouse clicks keep focus on the canvas, so Space still pans afterwards. */
const keepFocus = (event: PointerEvent) => event.preventDefault();

const buttonClass =
  'grid size-9 place-items-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50';

/** Approximate fly-out height per item (two-line role text included), used to keep it inside the viewport. */
const ITEM_HEIGHT = 60;

export interface ToolMenuItem<T extends ToolId> {
  id: T;
  label: string;
  role: string;
}

/**
 * Toolbar button that opens a fly-out of related tools (flowchart symbols, UML elements). The button shows
 * `triggerIcon`; picking an item activates its tool and calls `onPick`.
 */
export function ToolMenu<T extends ToolId>({
  label,
  title,
  tools,
  triggerIcon,
  icon,
  onPick,
}: {
  label: string;
  title: string;
  tools: ReadonlyArray<ToolMenuItem<T>>;
  triggerIcon: ReactNode;
  icon: (id: T) => ReactNode;
  onPick?: (id: T) => void;
}) {
  const canEdit = useCanvasStore((s) => s.session?.canEdit ?? false);
  const activeTool = useToolStore((s) => s.activeTool);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const items = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!open) return;
    items.current[0]?.focus();
    const onPointerDown = (event: globalThis.PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    // The fly-out is fixed-positioned from the button, so it would drift when the layout moves.
    const onScroll = (event: Event) => {
      const menu = root.current?.querySelector('[role="menu"]');
      if (event.target instanceof Node && menu?.contains(event.target)) return;
      setOpen(false);
    };
    const onResize = () => setOpen(false);
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  if (!canEdit) return null;

  const pressed = tools.some((tool) => tool.id === activeTool);

  const toggle = () => {
    if (!open && trigger.current) {
      // The toolbar scrolls and clips on short screens, so the fly-out is fixed and clamped to the viewport.
      const rect = trigger.current.getBoundingClientRect();
      const height = tools.length * ITEM_HEIGHT + 12;
      const top = Math.max(8, Math.min(rect.top, window.innerHeight - height - 8));
      setPosition({ left: rect.right + 8, top });
    }
    setOpen((value) => !value);
  };

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  };

  // A mouse pick leaves focus alone (a focused button would swallow Space, which pans); keyboard picks refocus.
  const pick = (id: T, event: MouseEvent) => {
    onPick?.(id);
    setTool(id);
    close(event.detail === 0);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const count = tools.length;
    const current = items.current.findIndex((item) => item === document.activeElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    items.current[(current + step + count) % count]?.focus();
  };

  return (
    <div ref={root} className="relative" onKeyDown={open ? onKeyDown : undefined}>
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-pressed={pressed}
        title={title}
        onPointerDown={keepFocus}
        onClick={toggle}
        className={cn(
          buttonClass,
          pressed && 'bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary',
        )}
      >
        {triggerIcon}
      </button>
      {open ? (
        <div
          role="menu"
          aria-label={title}
          style={position}
          className="fixed z-20 flex max-h-[calc(100vh-16px)] w-56 flex-col gap-0.5 overflow-y-auto rounded-xl border bg-background p-1.5 shadow-md"
        >
          {tools.map((tool, index) => (
            <button
              key={tool.id}
              ref={(node) => {
                items.current[index] = node;
              }}
              type="button"
              role="menuitem"
              aria-label={tool.label}
              onPointerDown={keepFocus}
              onClick={(event) => pick(tool.id, event)}
              className={cn(
                'flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50',
                activeTool === tool.id && 'text-primary',
              )}
            >
              {icon(tool.id)}
              <span className="flex flex-col leading-tight">
                <span>{tool.label}</span>
                <span className="text-xs text-muted-foreground">{tool.role}</span>
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
