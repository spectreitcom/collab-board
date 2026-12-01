import { cn } from '@board/ui/lib/utils';
import {
  Circle,
  Diamond,
  Hand,
  type LucideIcon,
  MousePointer2,
  Square,
  StickyNote,
  Triangle,
  Type,
} from 'lucide-react';

import { setTool } from '../../model/editor-commands';
import { type ToolId, useCanvasStore, useToolStore } from '../../stores';

interface ToolButton {
  id: ToolId;
  label: string;
  shortcut?: string;
  icon: LucideIcon;
  editOnly: boolean;
}

const TOOLBAR: ToolButton[] = [
  { id: 'select', label: 'Select', shortcut: 'V', icon: MousePointer2, editOnly: false },
  { id: 'hand', label: 'Hand', shortcut: 'H', icon: Hand, editOnly: false },
  { id: 'sticky', label: 'Sticky note', shortcut: 'N', icon: StickyNote, editOnly: true },
  { id: 'text', label: 'Text', shortcut: 'T', icon: Type, editOnly: true },
  { id: 'rectangle', label: 'Rectangle', shortcut: 'R', icon: Square, editOnly: true },
  { id: 'ellipse', label: 'Ellipse', shortcut: 'O', icon: Circle, editOnly: true },
  { id: 'diamond', label: 'Diamond', icon: Diamond, editOnly: true },
  { id: 'triangle', label: 'Triangle', icon: Triangle, editOnly: true },
];

export function ToolBar() {
  const activeTool = useToolStore((s) => s.activeTool);
  const canEdit = useCanvasStore((s) => s.session?.canEdit ?? false);
  const tools = TOOLBAR.filter((tool) => canEdit || !tool.editOnly);

  return (
    <div
      role="toolbar"
      aria-label="Tools"
      aria-orientation="vertical"
      className="flex flex-col gap-1 rounded-xl border bg-background p-1.5 shadow-sm"
    >
      {tools.map(({ id, label, shortcut, icon: Icon }) => (
        <button
          key={id}
          type="button"
          aria-label={label}
          aria-pressed={activeTool === id}
          aria-keyshortcuts={shortcut}
          title={shortcut ? `${label} (${shortcut})` : label}
          // Mouse clicks keep focus on the canvas, so Space still pans afterwards.
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => setTool(id)}
          className={cn(
            'grid size-9 place-items-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50',
            activeTool === id &&
              'bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary',
          )}
        >
          <Icon className="size-4" aria-hidden />
        </button>
      ))}
    </div>
  );
}
