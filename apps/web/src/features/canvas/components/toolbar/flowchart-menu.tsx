import { cn } from '@board/ui/lib/utils';
import {
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from 'react';

import { setTool } from '../../model/editor-commands';
import {
  type FlowchartToolId,
  useCanvasStore,
  useToolStore,
  useToolStyleStore,
} from '../../stores';
import { FLOWCHART_TOOLS } from './flowchart-tools';

/** Mouse clicks keep focus on the canvas, so Space still pans afterwards. */
const keepFocus = (event: PointerEvent) => event.preventDefault();

const buttonClass =
  'grid size-9 place-items-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50';

/** Approximate fly-out height, used to keep it inside the viewport. */
const MENU_HEIGHT = 220;

const SYMBOL_PATH: Record<FlowchartToolId, string> = {
  terminator: 'M7 6h10a5 5 0 0 1 0 10H7A5 5 0 0 1 7 6z',
  parallelogram: 'M8 6h12l-4 10H4z',
  subprocess: 'M4 6h16v10H4zM8 6v10M16 6v10',
  preparation: 'M8 6h8l4 5-4 5H8l-4-5z',
};

export function FlowchartSymbolIcon({ symbol }: { symbol: FlowchartToolId }) {
  return (
    <svg
      viewBox="0 0 24 22"
      className="size-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinejoin="round"
      strokeLinecap="round"
      data-symbol={symbol}
      aria-hidden
    >
      <path d={SYMBOL_PATH[symbol]} />
    </svg>
  );
}

/** Toolbar button for the flowchart symbols: shows the last used one and opens a fly-out with all four. */
export function FlowchartMenu() {
  const canEdit = useCanvasStore((s) => s.session?.canEdit ?? false);
  const activeTool = useToolStore((s) => s.activeTool);
  const lastTool = useToolStyleStore((s) => s.flowchartTool);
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

  const pressed = FLOWCHART_TOOLS.some((tool) => tool.id === activeTool);

  const toggle = () => {
    if (!open && trigger.current) {
      // The toolbar scrolls and clips on short screens, so the fly-out is fixed and clamped to the viewport.
      const rect = trigger.current.getBoundingClientRect();
      const top = Math.max(8, Math.min(rect.top, window.innerHeight - MENU_HEIGHT - 8));
      setPosition({ left: rect.right + 8, top });
    }
    setOpen((value) => !value);
  };

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  };

  // A mouse pick leaves focus alone (a focused button would swallow Space, which pans); keyboard picks refocus.
  const pick = (id: FlowchartToolId, event: MouseEvent) => {
    useToolStyleStore.getState().setFlowchartTool(id);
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
    const count = FLOWCHART_TOOLS.length;
    const current = items.current.findIndex((item) => item === document.activeElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    items.current[(current + step + count) % count]?.focus();
  };

  return (
    <div ref={root} className="relative" onKeyDown={open ? onKeyDown : undefined}>
      <button
        ref={trigger}
        type="button"
        aria-label="Flowchart"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-pressed={pressed}
        title="Flowchart symbols"
        onPointerDown={keepFocus}
        onClick={toggle}
        className={cn(
          buttonClass,
          pressed && 'bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary',
        )}
      >
        <FlowchartSymbolIcon symbol={lastTool} />
      </button>
      {open ? (
        <div
          role="menu"
          aria-label="Flowchart symbols"
          style={position}
          className="fixed z-20 flex w-56 flex-col gap-0.5 rounded-xl border bg-background p-1.5 shadow-md"
        >
          {FLOWCHART_TOOLS.map((tool, index) => (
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
              <FlowchartSymbolIcon symbol={tool.id} />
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
