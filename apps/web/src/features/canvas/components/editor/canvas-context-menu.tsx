import type { Point } from '@board/canvas-engine';
import { screenToWorld } from '@board/canvas-engine';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@board/ui/components/context-menu';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Group,
  Layers,
  Lock,
  LockOpen,
  Maximize,
  Scissors,
  SquareDashedMousePointer,
  Trash2,
  Ungroup,
} from 'lucide-react';
import { type MouseEvent, type ReactNode, useState } from 'react';

import {
  canGroupSelection,
  canUngroupSelection,
  groupSelection,
  ungroupSelection,
} from '../../model/arrange-commands';
import {
  deleteSelection,
  duplicateSelection,
  reorderSelection,
  selectAll,
  setSelectionLocked,
  zoomToContent,
} from '../../model/editor-commands';
import { isEffectivelyLocked } from '../../model/hierarchy';
import { copySelectionToSystemClipboard, pasteFromSystemClipboard } from '../../services/paste';
import { useCanvasStore, useSelectionStore, useViewportStore } from '../../stores';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
/** Shortcut hint in the platform's notation (⌘ on Apple devices, Ctrl elsewhere). */
const mod = (key: string) => (isMac ? `⌘${key}` : `Ctrl+${key}`);

/**
 * Right-click menu of the canvas (spec 26 contextual actions). A right click on an element selects it first (see
 * `BoardStage`), so the actions apply to what was clicked; on empty canvas the menu offers paste, select all and
 * zoom to fit. Read-only boards only get copy and view actions.
 */
export function CanvasContextMenu({ children }: { children: ReactNode }) {
  const [at, setAt] = useState<Point>({ x: 0, y: 0 });

  const onContextMenu = (event: MouseEvent<HTMLElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    setAt(
      screenToWorld(
        { x: event.clientX - bounds.left, y: event.clientY - bounds.top },
        useViewportStore.getState().viewport,
      ),
    );
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild onContextMenu={onContextMenu}>
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent aria-label="Canvas actions" className="w-56">
        <MenuItems at={at} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

function MenuItems({ at }: { at: Point }) {
  const canEdit = useCanvasStore((s) => s.session?.canEdit ?? false);
  const selectedIds = useSelectionStore((s) => s.selectedIds);
  const allLocked = useCanvasStore((s) =>
    selectedIds.every((id) => isEffectivelyLocked(s.elements, id)),
  );
  const paste = () => void pasteFromSystemClipboard(at);

  if (selectedIds.length === 0) {
    return (
      <>
        {canEdit ? (
          <ContextMenuItem onSelect={paste}>
            <ClipboardPaste aria-hidden />
            Paste here
            <ContextMenuShortcut>{mod('V')}</ContextMenuShortcut>
          </ContextMenuItem>
        ) : null}
        <ContextMenuItem onSelect={selectAll}>
          <SquareDashedMousePointer aria-hidden />
          Select all
          <ContextMenuShortcut>{mod('A')}</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={zoomToContent}>
          <Maximize aria-hidden />
          Zoom to fit
          <ContextMenuShortcut>⇧1</ContextMenuShortcut>
        </ContextMenuItem>
      </>
    );
  }

  const editable = canEdit && !allLocked;
  return (
    <>
      {editable ? (
        <ContextMenuItem
          onSelect={() =>
            void copySelectionToSystemClipboard().then((copied) => {
              if (copied) deleteSelection();
            })
          }
        >
          <Scissors aria-hidden />
          Cut
          <ContextMenuShortcut>{mod('X')}</ContextMenuShortcut>
        </ContextMenuItem>
      ) : null}
      <ContextMenuItem onSelect={() => void copySelectionToSystemClipboard()}>
        <Copy aria-hidden />
        Copy
        <ContextMenuShortcut>{mod('C')}</ContextMenuShortcut>
      </ContextMenuItem>
      {canEdit ? (
        <ContextMenuItem onSelect={paste}>
          <ClipboardPaste aria-hidden />
          Paste
          <ContextMenuShortcut>{mod('V')}</ContextMenuShortcut>
        </ContextMenuItem>
      ) : null}
      {editable ? (
        <ContextMenuItem onSelect={duplicateSelection}>
          <CopyPlus aria-hidden />
          Duplicate
          <ContextMenuShortcut>{mod('D')}</ContextMenuShortcut>
        </ContextMenuItem>
      ) : null}
      {editable ? (
        <>
          <ContextMenuSeparator />
          <ContextMenuSub>
            <ContextMenuSubTrigger>
              <Layers aria-hidden />
              Order
            </ContextMenuSubTrigger>
            <ContextMenuSubContent className="w-52">
              <ContextMenuItem onSelect={() => reorderSelection('front')}>
                <ArrowUpToLine aria-hidden />
                Bring to front
                <ContextMenuShortcut>{mod('⇧]')}</ContextMenuShortcut>
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => reorderSelection('forward')}>
                <ArrowUp aria-hidden />
                Bring forward
                <ContextMenuShortcut>{mod(']')}</ContextMenuShortcut>
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => reorderSelection('backward')}>
                <ArrowDown aria-hidden />
                Send backward
                <ContextMenuShortcut>{mod('[')}</ContextMenuShortcut>
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => reorderSelection('back')}>
                <ArrowDownToLine aria-hidden />
                Send to back
                <ContextMenuShortcut>{mod('⇧[')}</ContextMenuShortcut>
              </ContextMenuItem>
            </ContextMenuSubContent>
          </ContextMenuSub>
          {canGroupSelection() ? (
            <ContextMenuItem onSelect={() => groupSelection()}>
              <Group aria-hidden />
              Group
              <ContextMenuShortcut>{mod('G')}</ContextMenuShortcut>
            </ContextMenuItem>
          ) : null}
          {canUngroupSelection() ? (
            <ContextMenuItem onSelect={ungroupSelection}>
              <Ungroup aria-hidden />
              Ungroup
              <ContextMenuShortcut>{mod('⇧G')}</ContextMenuShortcut>
            </ContextMenuItem>
          ) : null}
        </>
      ) : null}
      {canEdit ? (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => setSelectionLocked(!allLocked)}>
            {allLocked ? <LockOpen aria-hidden /> : <Lock aria-hidden />}
            {allLocked ? 'Unlock' : 'Lock'}
          </ContextMenuItem>
        </>
      ) : null}
      {editable ? (
        <ContextMenuItem destructive onSelect={deleteSelection}>
          <Trash2 aria-hidden />
          Delete
          <ContextMenuShortcut>⌫</ContextMenuShortcut>
        </ContextMenuItem>
      ) : null}
    </>
  );
}
