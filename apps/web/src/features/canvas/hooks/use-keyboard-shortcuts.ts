import { useEffect } from 'react';

import {
  cancel,
  deleteSelection,
  duplicateSelection,
  nudgeSelection,
  reorderSelection,
  selectAll,
  setTool,
  zoomToContent,
} from '../model/editor-commands';
import { redo, undo } from '../history/history-store';
import { groupSelection, ungroupSelection } from '../model/arrange-commands';
import { useShortcutHelpStore } from '../stores/shortcut-help-store';
import { useToolStore, useViewportStore } from '../stores';
import {
  isControlTarget,
  isMenuTarget,
  isTypingTarget,
  resolveShortcut,
  type ShortcutAction,
} from './shortcuts';

function run(action: ShortcutAction): void {
  const viewport = useViewportStore.getState();
  switch (action.type) {
    case 'tool':
      return setTool(action.tool);
    case 'delete':
      return deleteSelection();
    case 'cancel':
      return cancel();
    case 'selectAll':
      return selectAll();
    case 'duplicate':
      return duplicateSelection();
    case 'group':
      groupSelection();
      return;
    case 'ungroup':
      return ungroupSelection();
    case 'help':
      return useShortcutHelpStore.getState().toggle();
    case 'undo':
      undo();
      return;
    case 'redo':
      redo();
      return;
    case 'nudge':
      return nudgeSelection(action.dx, action.dy);
    case 'reorder':
      return reorderSelection(action.action);
    case 'zoomIn':
      return viewport.zoomIn();
    case 'zoomOut':
      return viewport.zoomOut();
    case 'zoomReset':
      return viewport.resetZoom();
    case 'zoomFit':
      return zoomToContent();
  }
}

/** Window-level editor shortcuts, active while the editor is mounted. */
export function useKeyboardShortcuts(): void {
  useEffect(() => {
    const tools = useToolStore.getState;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        isTypingTarget(event.target) ||
        isMenuTarget(event.target) ||
        tools().interaction.mode === 'EDITING_TEXT'
      ) {
        return;
      }
      if (event.code === 'Space') {
        if (isControlTarget(event.target)) return;
        event.preventDefault();
        if (!event.repeat) tools().setSpacePressed(true);
        return;
      }
      const action = resolveShortcut(event);
      if (!action) return;
      event.preventDefault();
      run(action);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') tools().setSpacePressed(false);
    };
    const onBlur = () => tools().setSpacePressed(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);
}
