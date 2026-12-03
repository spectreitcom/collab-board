import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from '@board/ui/components/context-menu';
import { childrenOf } from '@board/mindmap-engine';
import {
  Braces,
  ChevronsDownUp,
  ChevronsUpDown,
  ClipboardPaste,
  Copy,
  CopyPlus,
  CornerDownRight,
  Focus,
  ListPlus,
  Network,
  Scissors,
  Shrink,
  Spline,
  SquareDashed,
  Trash2,
  Unlink,
} from 'lucide-react';
import type { ReactNode } from 'react';

import { isMacPlatform } from '../hooks/mindmap-shortcuts';
import {
  copyFromMenu,
  cutFromMenu,
  duplicateSelection,
  pasteFromMenu,
} from '../model/clipboard-commands';
import {
  addChildTopic,
  addSiblingTopic,
  deleteTopicKeepChildren,
  deleteTopics,
  insertParentTopic,
  structureTree,
  toggleTopicCollapsed,
} from '../model/mindmap-commands';
import {
  addBoundaryToSelection,
  addSummaryToSelection,
  deleteSelectedStructure,
  startRelationship,
} from '../model/structure-commands';
import { isFolded, type StructureSelection, useMindMapStore } from '../stores/mindmap-store';

/** Shortcut hint in the platform's notation (⌘ on Apple devices, Ctrl elsewhere). */
const mod = (key: string) => (isMacPlatform() ? `⌘${key}` : `Ctrl+${key}`);

/**
 * Right-click menu of the map (spec "Context menu on topics"). A right click on a topic, relationship or boundary
 * selects it first (see `useMapPointer`), so the actions apply to it. Read-only maps only offer copy and folding.
 */
export function TopicContextMenu({ children }: { children: ReactNode }) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent aria-label="Topic actions" className="w-60">
        <MenuItems />
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** The menu of a selected relationship or boundary. */
function StructureMenuItems({ picked, canEdit }: { picked: StructureSelection; canEdit: boolean }) {
  if (!canEdit) return <ContextMenuItem disabled>No actions for this item</ContextMenuItem>;
  return (
    <ContextMenuItem destructive onSelect={() => deleteSelectedStructure()}>
      <Trash2 aria-hidden />
      {picked.kind === 'relationships' ? 'Delete relationship' : 'Delete boundary'}
      <ContextMenuShortcut>⌫</ContextMenuShortcut>
    </ContextMenuItem>
  );
}

function MenuItems() {
  const picked = useMindMapStore((s) => s.structureSelection);
  const primary = useMindMapStore((s) => s.primary);
  const selection = useMindMapStore((s) => s.selection);
  const canEdit = useMindMapStore((s) => s.session?.canEdit ?? false);
  const collapsed = useMindMapStore((s) => (primary ? isFolded(s, primary) : false));
  const focusId = useMindMapStore((s) => s.focusId);
  const tree = structureTree();
  if (picked) return <StructureMenuItems picked={picked} canEdit={canEdit} />;
  if (!primary || !tree?.nodes.has(primary)) {
    return <ContextMenuItem disabled>Select a topic first</ContextMenuItem>;
  }
  const isRoot = primary === tree.rootId;
  // The focus topic acts as the central topic: no siblings, parents, ranges or duplicates around it.
  const isFocus = primary === focusId;
  const asRoot = isRoot || isFocus;
  const foldable = !asRoot && (collapsed || childrenOf(tree, primary).length > 0);
  const focusKey = isMacPlatform() ? '⇧⌘F' : 'Ctrl+Shift+F';

  return (
    <>
      {canEdit ? (
        <>
          <ContextMenuItem onSelect={() => addChildTopic(primary)}>
            <CornerDownRight aria-hidden />
            Add child topic
            <ContextMenuShortcut>Tab</ContextMenuShortcut>
          </ContextMenuItem>
          {!asRoot ? (
            <>
              <ContextMenuItem onSelect={() => addSiblingTopic(primary, 'after')}>
                <ListPlus aria-hidden />
                Add sibling topic
                <ContextMenuShortcut>↵</ContextMenuShortcut>
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => insertParentTopic(primary)}>
                <Network aria-hidden />
                Add parent topic
                <ContextMenuShortcut>{mod('↵')}</ContextMenuShortcut>
              </ContextMenuItem>
            </>
          ) : null}
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => startRelationship()}>
            <Spline aria-hidden />
            Add relationship
            <ContextMenuShortcut>{mod('R')}</ContextMenuShortcut>
          </ContextMenuItem>
          {!asRoot ? (
            <>
              <ContextMenuItem onSelect={() => addBoundaryToSelection()}>
                <SquareDashed aria-hidden />
                Add boundary
                <ContextMenuShortcut>
                  {isMacPlatform() ? '⇧⌘B' : 'Ctrl+Shift+B'}
                </ContextMenuShortcut>
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => addSummaryToSelection()}>
                <Braces aria-hidden />
                Add summary
                <ContextMenuShortcut>{mod(']')}</ContextMenuShortcut>
              </ContextMenuItem>
            </>
          ) : null}
        </>
      ) : null}
      {canEdit ? <ContextMenuSeparator /> : null}
      <ContextMenuItem onSelect={() => void copyFromMenu()}>
        <Copy aria-hidden />
        Copy
        <ContextMenuShortcut>{mod('C')}</ContextMenuShortcut>
      </ContextMenuItem>
      {canEdit ? (
        <>
          {!isRoot ? (
            <ContextMenuItem onSelect={() => void cutFromMenu()}>
              <Scissors aria-hidden />
              Cut
              <ContextMenuShortcut>{mod('X')}</ContextMenuShortcut>
            </ContextMenuItem>
          ) : null}
          <ContextMenuItem onSelect={() => void pasteFromMenu()}>
            <ClipboardPaste aria-hidden />
            Paste
            <ContextMenuShortcut>{mod('V')}</ContextMenuShortcut>
          </ContextMenuItem>
          {!asRoot ? (
            <ContextMenuItem onSelect={() => duplicateSelection()}>
              <CopyPlus aria-hidden />
              Duplicate
              <ContextMenuShortcut>{mod('D')}</ContextMenuShortcut>
            </ContextMenuItem>
          ) : null}
        </>
      ) : null}
      {isRoot ? null : (
        <>
          <ContextMenuSeparator />
          {isFocus ? (
            <ContextMenuItem onSelect={() => useMindMapStore.getState().exitFocus()}>
              <Shrink aria-hidden />
              Exit focus
              <ContextMenuShortcut>{focusKey}</ContextMenuShortcut>
            </ContextMenuItem>
          ) : (
            <ContextMenuItem onSelect={() => useMindMapStore.getState().enterFocus(primary)}>
              <Focus aria-hidden />
              Focus on topic
              <ContextMenuShortcut>{focusKey}</ContextMenuShortcut>
            </ContextMenuItem>
          )}
        </>
      )}
      {foldable ? (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => toggleTopicCollapsed(primary)}>
            {collapsed ? <ChevronsUpDown aria-hidden /> : <ChevronsDownUp aria-hidden />}
            {collapsed ? 'Expand' : 'Collapse'}
            <ContextMenuShortcut>{mod('/')}</ContextMenuShortcut>
          </ContextMenuItem>
        </>
      ) : null}
      {canEdit && !isRoot ? (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem destructive onSelect={() => deleteTopics(selection)}>
            <Trash2 aria-hidden />
            Delete
            <ContextMenuShortcut>⌫</ContextMenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem destructive onSelect={() => deleteTopicKeepChildren(primary)}>
            <Unlink aria-hidden />
            Delete topic only
            <ContextMenuShortcut>⇧⌫</ContextMenuShortcut>
          </ContextMenuItem>
        </>
      ) : null}
    </>
  );
}
