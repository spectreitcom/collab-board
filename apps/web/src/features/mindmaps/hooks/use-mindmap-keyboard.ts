import type { NavigationDirection } from '@board/mindmap-engine';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { flushSync } from 'react-dom';

import { isControlTarget, isMenuTarget, isTypingTarget } from '~/features/canvas/hooks/shortcuts';

import { redoMindMap, undoMindMap } from '../history/connect-mindmap-history';
import {
  addChildTopic,
  addSiblingTopic,
  deleteTopicKeepChildren,
  deleteTopics,
  indentTopic,
  insertParentTopic,
  moveTopicAmongSiblings,
  outdentTopic,
  setTopicPriority,
  startEditingTopic,
  toggleTopicCollapsed,
} from '../model/mindmap-commands';
import {
  addBoundaryToSelection,
  addSummaryToSelection,
  cancelRelationship,
  deleteSelectedStructure,
  startRelationship,
} from '../model/structure-commands';
import {
  copySelectionTo,
  cutSelectionTo,
  duplicateSelection,
  pasteFrom,
} from '../model/clipboard-commands';
import { useMindMapStore } from '../stores/mindmap-store';
import { useSidePanelStore } from '../stores/side-panel-store';
import { useStructureToolStore } from '../stores/structure-tool-store';
import { keyInputOf, type MindMapAction, resolveMindMapShortcut } from './mindmap-shortcuts';

export interface MindMapKeyboardOptions {
  /** The topic in `direction` of `from` in the current view (spatial on the map, row order in the outline). */
  navigate: (from: string, direction: NavigationDirection) => string;
  /** Home: the root was selected; the view brings it into the middle. */
  onSelectRoot: (rootId: string) => void;
  /** `?` with nothing selected. */
  onHelp: () => void;
  /** Mod + F: open or focus the search. */
  onSearch: () => void;
  /** The search bar is open: Escape closes it first (the bar handles that key itself). */
  searchOpen: boolean;
}

/**
 * Escape outside fields, menus and dialogs (Ruling P3): one level per press — an open search (closed by the bar
 * itself), then the relationship tool, then zen, then the focus. False when there is nothing to leave.
 */
function escapeOneLevel(options: MindMapKeyboardOptions): boolean {
  if (options.searchOpen) return false;
  if (useStructureToolStore.getState().relationshipFrom !== null) {
    cancelRelationship();
    return true;
  }
  const store = useMindMapStore.getState();
  if (store.zen) {
    store.setZen(false);
    return true;
  }
  if (store.focusId !== null) {
    store.exitFocus();
    return true;
  }
  return false;
}

/** Mod + Shift + F: focus on the primary topic; on the focus topic, the root or without a selection the focus ends. */
export function toggleFocus(): void {
  const { primary, focusId, session, enterFocus, exitFocus } = useMindMapStore.getState();
  if (primary === null || primary === focusId || primary === session?.boardId) exitFocus();
  else enterFocus(primary);
}

/**
 * Runs an action on the primary topic; returns whether the key was used. `composing`: the key starts a composition
 * (dead key, IME), which must land in the title field.
 */
function run(action: MindMapAction, options: MindMapKeyboardOptions, composing: boolean): boolean {
  const store = useMindMapStore.getState();
  const primary = store.primary;
  const rootId = store.session?.boardId ?? null;
  const onPrimary = (fn: (id: string) => unknown): boolean => {
    if (primary === null) return false;
    fn(primary);
    return true;
  };
  // Editing keys do nothing on a read-only map (and keep their browser meaning).
  const edit = (fn: (id: string) => unknown): boolean =>
    store.session?.canEdit === true && onPrimary(fn);
  switch (action.type) {
    case 'undo':
      undoMindMap();
      return true;
    case 'redo':
      redoMindMap();
      return true;
    case 'expandAll':
      store.expandAll();
      return true;
    case 'toggleView':
      store.setView(store.view === 'map' ? 'outline' : 'map');
      return true;
    case 'selectRoot': {
      // While focused, the focus topic is the root on screen.
      const target = store.focusId ?? rootId;
      if (!target) return false;
      store.select([target], target);
      options.onSelectRoot(target);
      return true;
    }
    // View state: on read-only maps too.
    case 'toggleFocus':
      toggleFocus();
      return true;
    case 'toggleZen':
      store.setZen(!store.zen);
      return true;
    case 'commitEdit':
    case 'cancelEdit':
    case 'commitAndAddChild':
      return false; // handled by the title textarea
    case 'navigate':
      return onPrimary((id) => {
        const next = options.navigate(id, action.direction);
        store.select([next], next);
      });
    case 'toggleCollapse':
      return onPrimary(toggleTopicCollapsed);
    case 'startEdit':
      return edit((id) => {
        if (!composing) return startEditingTopic(id, action.text);
        // Render and focus the (emptied) field before this keydown returns, so the composed character goes into it.
        flushSync(() => startEditingTopic(id, ''));
      });
    case 'addChild':
      return edit(addChildTopic);
    case 'addSibling':
      return edit((id) => addSiblingTopic(id, action.where));
    case 'insertParent':
      return edit(insertParentTopic);
    case 'delete':
      // A selected relationship or boundary replaces the topic selection.
      if (store.structureSelection) return deleteSelectedStructure();
      return edit(() => deleteTopics(store.selection));
    case 'deleteKeepChildren':
      return edit(deleteTopicKeepChildren);
    case 'moveAmongSiblings':
      return edit((id) => moveTopicAmongSiblings(id, action.dir));
    case 'indent':
      return edit(indentTopic);
    case 'outdent':
      return edit(outdentTopic);
    case 'setPriority':
      return edit(() => setTopicPriority(action.priority));
    // Opening the note works on read-only maps too (the panel shows it read-only).
    case 'openNote':
      return onPrimary(() => useSidePanelStore.getState().openNote());
    case 'editLabels':
      return edit(() => useSidePanelStore.getState().openPopover('labels'));
    case 'editHyperlink':
      return edit(() => useSidePanelStore.getState().openPopover('hyperlink'));
    case 'search':
      options.onSearch();
      return true;
    // On editable maps these keys are kept from the browser (reload, bookmarks bar, forward) even when the selection
    // does not allow the action; read-only maps leave them to the browser.
    case 'startRelationship':
      if (store.session?.canEdit !== true) return false;
      // The tool works on the map: from the outline it switches there.
      if (startRelationship() && store.view !== 'map') store.setView('map');
      return true;
    case 'addBoundary':
      if (store.session?.canEdit !== true) return false;
      addBoundaryToSelection();
      return true;
    case 'addSummary':
      if (store.session?.canEdit !== true) return false;
      addSummaryToSelection();
      return true;
    // Left to the browser, which fires the clipboard event `useMindMapClipboard` handles.
    case 'copy':
    case 'cut':
    case 'paste':
      return false;
    // Kept from the browser (bookmark) on editable maps even when nothing can be duplicated.
    case 'duplicate':
      if (store.session?.canEdit !== true) return false;
      duplicateSelection();
      return true;
    case 'escape':
      return escapeOneLevel(options);
  }
}

/**
 * Window-level keyboard of the mind map editor while it is mounted (spec "Keyboard"). Keys typed into fields, menus
 * and dialogs, and keys on focused controls (buttons, links: Tab, Enter and Space keep their meaning — only Mod + F
 * opens the search from them, Mod + Shift + F / . toggle focus and zen, and Escape leaves one level) are left alone;
 * the title textarea handles its own keys. Read-only maps ignore editing keys (the commands refuse them) but keep
 * navigation, folding, focus and zen. Also handles the clipboard (`useMindMapClipboard`).
 */
export function useMindMapKeyboard(options: MindMapKeyboardOptions): void {
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isMenuTarget(event.target)) return;
      if (event.target instanceof HTMLElement && event.target.closest('[role="dialog"]')) return;
      const store = useMindMapStore.getState();
      if (!store.session || store.editing) return;
      if (isControlTarget(event.target)) {
        // Mod + F also works from a focused button (toolbar, panel tabs); text fields keep the browser's find.
        if (isTypingTarget(event.target)) return;
        const type = resolveMindMapShortcut(keyInputOf(event, false))?.type;
        // Escape also works from a focused control (the relationship tool's button, `Exit zen`, a crumb keep the focus).
        if (type === 'escape') {
          if (escapeOneLevel(latest.current)) event.preventDefault();
          return;
        }
        if (type === 'toggleFocus' || type === 'toggleZen') {
          event.preventDefault();
          run({ type }, latest.current, false);
          return;
        }
        if (type !== 'search') return;
        event.preventDefault();
        latest.current.onSearch();
        return;
      }
      if (event.key === '?' && store.selection.length === 0) {
        event.preventDefault();
        latest.current.onHelp();
        return;
      }
      const input = keyInputOf(event, false);
      const action = resolveMindMapShortcut(input);
      // Dead keys and IME input reach the title through composition: their keydown is left alone.
      const composing = input.isComposing || event.key === 'Dead' || event.key === 'Process';
      if (!action || !run(action, latest.current, composing)) return;
      if (!(action.type === 'startEdit' && composing)) event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  useMindMapClipboard();
}

/** Text selected on the page (a note, a dialog) is copied as text, not as topics. */
function hasTextSelection(): boolean {
  const selection = window.getSelection();
  return selection !== null && !selection.isCollapsed && selection.toString().length > 0;
}

/** Whether a clipboard event is the editor's: not in a field, menu or dialog, not while editing a title. */
function isEditorClipboardEvent(event: ClipboardEvent): event is ClipboardEvent & {
  clipboardData: DataTransfer;
} {
  if (event.defaultPrevented || !event.clipboardData) return false;
  if (isTypingTarget(event.target) || isMenuTarget(event.target)) return false;
  if (event.target instanceof HTMLElement && event.target.closest('[role="dialog"]')) return false;
  const store = useMindMapStore.getState();
  return store.session !== null && store.editing === null;
}

/**
 * Clipboard of the mind map editor while it is mounted (MM4): Mod + C / X copy or cut the selected branches, Mod + V
 * pastes copied branches or text under the primary topic. Text fields, the title being edited, menus, dialogs and
 * text selected on the page keep the browser's clipboard. Uses the clipboard events, which need no permission.
 */
function useMindMapClipboard(): void {
  useEffect(() => {
    const onCopy = (event: ClipboardEvent) => {
      if (!isEditorClipboardEvent(event) || hasTextSelection()) return;
      if (copySelectionTo(event.clipboardData)) event.preventDefault();
    };
    const onCut = (event: ClipboardEvent) => {
      if (!isEditorClipboardEvent(event) || hasTextSelection()) return;
      if (cutSelectionTo(event.clipboardData)) event.preventDefault();
    };
    const onPaste = (event: ClipboardEvent) => {
      if (!isEditorClipboardEvent(event)) return;
      if (pasteFrom(event.clipboardData)) event.preventDefault();
    };
    window.addEventListener('copy', onCopy);
    window.addEventListener('cut', onCut);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('copy', onCopy);
      window.removeEventListener('cut', onCut);
      window.removeEventListener('paste', onPaste);
    };
  }, []);
}
