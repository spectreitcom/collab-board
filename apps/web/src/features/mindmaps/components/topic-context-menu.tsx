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
  ChevronsDownUp,
  ChevronsUpDown,
  CornerDownRight,
  ListPlus,
  Network,
  Trash2,
  Unlink,
} from 'lucide-react';
import type { ReactNode } from 'react';

import { isMacPlatform } from '../hooks/mindmap-shortcuts';
import {
  addChildTopic,
  addSiblingTopic,
  deleteTopicKeepChildren,
  deleteTopics,
  insertParentTopic,
  structureTree,
  toggleTopicCollapsed,
} from '../model/mindmap-commands';
import { isFolded, useMindMapStore } from '../stores/mindmap-store';

/** Shortcut hint in the platform's notation (⌘ on Apple devices, Ctrl elsewhere). */
const mod = (key: string) => (isMacPlatform() ? `⌘${key}` : `Ctrl+${key}`);

/**
 * Right-click menu of the map (spec "Context menu on topics"). A right click on a topic selects it first (see
 * `useMapPointer`), so the actions apply to the clicked topic. Read-only maps only offer folding.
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

function MenuItems() {
  const primary = useMindMapStore((s) => s.primary);
  const selection = useMindMapStore((s) => s.selection);
  const canEdit = useMindMapStore((s) => s.session?.canEdit ?? false);
  const collapsed = useMindMapStore((s) => (primary ? isFolded(s, primary) : false));
  const tree = structureTree();
  if (!primary || !tree?.nodes.has(primary)) {
    return <ContextMenuItem disabled>Select a topic first</ContextMenuItem>;
  }
  const isRoot = primary === tree.rootId;
  const foldable = !isRoot && (collapsed || childrenOf(tree, primary).length > 0);

  return (
    <>
      {canEdit ? (
        <>
          <ContextMenuItem onSelect={() => addChildTopic(primary)}>
            <CornerDownRight aria-hidden />
            Add child topic
            <ContextMenuShortcut>Tab</ContextMenuShortcut>
          </ContextMenuItem>
          {!isRoot ? (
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
        </>
      ) : null}
      {foldable ? (
        <>
          {canEdit ? <ContextMenuSeparator /> : null}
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
      {!canEdit && !foldable ? (
        <ContextMenuItem disabled>No actions for this topic</ContextMenuItem>
      ) : null}
    </>
  );
}
