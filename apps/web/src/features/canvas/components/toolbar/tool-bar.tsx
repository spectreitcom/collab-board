import { ASSET_MIME_TYPES } from '@board/contracts';
import { cn } from '@board/ui/lib/utils';
import {
  Circle,
  Diamond,
  Eraser,
  Frame,
  Hand,
  Highlighter,
  ImagePlus,
  Link2,
  type LucideIcon,
  MessageCircle,
  MousePointer2,
  PenLine,
  Redo2,
  Spline,
  Square,
  StickyNote,
  Table,
  Triangle,
  Type,
  Undo2,
} from 'lucide-react';
import { Fragment, type PointerEvent, useRef, useState } from 'react';

import { redo, undo, useHistoryStore } from '../../history/history-store';

import { setTool } from '../../model/editor-commands';
import { insertImages } from '../../services/media';
import { type ToolId, useCanvasStore, useToolStore } from '../../stores';
import { FlowchartMenu } from './flowchart-menu';
import { BpmnMenu } from './bpmn-menu';
import { UmlMenu } from './uml-menu';
import { LinkDialog } from './link-dialog';

interface ToolButton {
  id: ToolId;
  label: string;
  shortcut?: string;
  icon: LucideIcon;
}

/** Groups separated by dividers; everything after the first group needs edit permission (Comment: comment permission). */
const GROUPS: ToolButton[][] = [
  [
    { id: 'select', label: 'Select', shortcut: 'V', icon: MousePointer2 },
    { id: 'hand', label: 'Hand', shortcut: 'H', icon: Hand },
  ],
  [
    { id: 'sticky', label: 'Sticky note', shortcut: 'N', icon: StickyNote },
    { id: 'text', label: 'Text', shortcut: 'T', icon: Type },
    { id: 'rectangle', label: 'Rectangle', shortcut: 'R', icon: Square },
    { id: 'ellipse', label: 'Ellipse', shortcut: 'O', icon: Circle },
    { id: 'diamond', label: 'Diamond (decision)', icon: Diamond },
    { id: 'triangle', label: 'Triangle', icon: Triangle },
  ],
  [
    { id: 'pen', label: 'Pen', shortcut: 'P', icon: PenLine },
    { id: 'highlighter', label: 'Highlighter', shortcut: 'M', icon: Highlighter },
    { id: 'eraser', label: 'Eraser', shortcut: 'E', icon: Eraser },
  ],
  [
    { id: 'connector', label: 'Connector', shortcut: 'L', icon: Spline },
    { id: 'frame', label: 'Frame', shortcut: 'F', icon: Frame },
  ],
];

/** Mouse clicks keep focus on the canvas, so Space still pans afterwards. */
const keepFocus = (event: PointerEvent) => event.preventDefault();

const buttonClass =
  'grid size-9 place-items-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50';

export function ToolBar() {
  const activeTool = useToolStore((s) => s.activeTool);
  const canEdit = useCanvasStore((s) => s.session?.canEdit ?? false);
  const canComment = useCanvasStore((s) => s.session?.canComment ?? false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const groups = canEdit ? GROUPS : GROUPS.slice(0, 1);

  return (
    <div
      role="toolbar"
      aria-label="Tools"
      aria-orientation="vertical"
      className="flex max-h-full flex-col gap-1 overflow-y-auto rounded-xl border bg-background p-1.5 shadow-sm [scrollbar-width:none] [&>*]:shrink-0"
    >
      {groups.map((group, index) => (
        <Fragment key={group[0]!.id}>
          {index > 0 ? <hr className="mx-1 border-border" /> : null}
          {group.map(({ id, label, shortcut, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-label={label}
              aria-pressed={activeTool === id}
              aria-keyshortcuts={shortcut}
              title={shortcut ? `${label} (${shortcut})` : label}
              onPointerDown={keepFocus}
              onClick={() => setTool(id)}
              className={cn(
                buttonClass,
                activeTool === id &&
                  'bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary',
              )}
            >
              <Icon className="size-4" aria-hidden />
            </button>
          ))}
          {index === 0 && canComment ? (
            <>
              <hr className="mx-1 border-border" />
              <button
                type="button"
                aria-label="Comment"
                aria-pressed={activeTool === 'comment'}
                aria-keyshortcuts="C"
                title="Comment (C)"
                onPointerDown={keepFocus}
                onClick={() => setTool('comment')}
                className={cn(
                  buttonClass,
                  activeTool === 'comment' &&
                    'bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary',
                )}
              >
                <MessageCircle className="size-4" aria-hidden />
              </button>
            </>
          ) : null}
          {index === 1 ? (
            <>
              <FlowchartMenu />
              <button
                type="button"
                aria-label="Entity"
                aria-pressed={activeTool === 'entity'}
                title="Entity"
                onPointerDown={keepFocus}
                onClick={() => setTool('entity')}
                className={cn(
                  buttonClass,
                  activeTool === 'entity' &&
                    'bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary',
                )}
              >
                <Table className="size-4" aria-hidden />
              </button>
              <UmlMenu />
              <BpmnMenu />
            </>
          ) : null}
        </Fragment>
      ))}
      {canEdit ? (
        <>
          <hr className="mx-1 border-border" />
          <button
            type="button"
            aria-label="Image"
            title="Image (or paste / drop a file)"
            onPointerDown={keepFocus}
            onClick={() => fileInput.current?.click()}
            className={buttonClass}
          >
            <ImagePlus className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            aria-label="Link or video"
            title="Link or video (or paste a URL)"
            onPointerDown={keepFocus}
            onClick={() => setLinkOpen(true)}
            className={buttonClass}
          >
            <Link2 className="size-4" aria-hidden />
          </button>
          <input
            ref={fileInput}
            type="file"
            accept={ASSET_MIME_TYPES.join(',')}
            multiple
            hidden
            aria-label="Choose images"
            onChange={(event) => {
              const files = [...(event.target.files ?? [])];
              event.target.value = '';
              if (files.length > 0) void insertImages(files);
            }}
          />
          <LinkDialog open={linkOpen} onOpenChange={setLinkOpen} />
          <hr className="mx-1 border-border" />
          <HistoryButtons />
        </>
      ) : null}
    </div>
  );
}

function HistoryButtons() {
  const canUndo = useHistoryStore((s) => s.canUndo);
  const canRedo = useHistoryStore((s) => s.canRedo);
  const disabled = 'disabled:pointer-events-none disabled:opacity-40';
  return (
    <>
      <button
        type="button"
        aria-label="Undo"
        aria-keyshortcuts="Control+Z Meta+Z"
        title="Undo (Ctrl/⌘ + Z)"
        disabled={!canUndo}
        onPointerDown={keepFocus}
        onClick={() => undo()}
        className={cn(buttonClass, disabled)}
      >
        <Undo2 className="size-4" aria-hidden />
      </button>
      <button
        type="button"
        aria-label="Redo"
        aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z"
        title="Redo (Ctrl/⌘ + Shift + Z)"
        disabled={!canRedo}
        onPointerDown={keepFocus}
        onClick={() => redo()}
        className={cn(buttonClass, disabled)}
      >
        <Redo2 className="size-4" aria-hidden />
      </button>
    </>
  );
}
