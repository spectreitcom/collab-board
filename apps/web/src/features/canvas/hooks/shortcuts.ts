import type { ReorderAction } from '@board/canvas-engine';

import type { ToolId } from '../stores';

export type ShortcutAction =
  | { type: 'tool'; tool: ToolId }
  | { type: 'delete' }
  | { type: 'cancel' }
  | { type: 'selectAll' }
  | { type: 'duplicate' }
  | { type: 'group' }
  | { type: 'ungroup' }
  | { type: 'help' }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'nudge'; dx: number; dy: number }
  | { type: 'reorder'; action: ReorderAction }
  | { type: 'zoomIn' }
  | { type: 'zoomOut' }
  | { type: 'zoomReset' }
  | { type: 'zoomFit' };

export interface KeyInput {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/**
 * Single-key tool shortcuts (spec section 25). L opens the connector tool (lines and arrows are connectors), M the
 * highlighter and E the eraser (not in the spec table); C opens the comment tool (Phase 8.3). Copy, cut and paste
 * are handled through the clipboard events, not here.
 */
const TOOL_KEYS: Record<string, ToolId> = {
  v: 'select',
  h: 'hand',
  n: 'sticky',
  t: 'text',
  r: 'rectangle',
  o: 'ellipse',
  p: 'pen',
  m: 'highlighter',
  e: 'eraser',
  l: 'connector',
  f: 'frame',
  c: 'comment',
};

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Maps a key press to an editor action. `Ctrl` and `Cmd` are equivalent. */
export function resolveShortcut(input: KeyInput): ShortcutAction | null {
  const mod = input.ctrlKey || input.metaKey;
  const key = input.key.toLowerCase();

  if (mod && !input.altKey) {
    if (key === 'z') return { type: input.shiftKey ? 'redo' : 'undo' };
    if (key === 'y' && !input.shiftKey) return { type: 'redo' };
    if (key === 'a' && !input.shiftKey) return { type: 'selectAll' };
    if (key === 'd' && !input.shiftKey) return { type: 'duplicate' };
    if (key === 'g') return { type: input.shiftKey ? 'ungroup' : 'group' };
    if (input.code === 'BracketRight')
      return { type: 'reorder', action: input.shiftKey ? 'front' : 'forward' };
    if (input.code === 'BracketLeft')
      return { type: 'reorder', action: input.shiftKey ? 'back' : 'backward' };
    if (key === '=' || key === '+') return { type: 'zoomIn' };
    if (key === '-') return { type: 'zoomOut' };
    if (key === '0') return { type: 'zoomReset' };
    return null;
  }
  if (input.altKey || mod) return null;

  if (input.key === 'Delete' || input.key === 'Backspace') return { type: 'delete' };
  if (input.key === 'Escape') return { type: 'cancel' };
  const arrow = ARROWS[input.key];
  if (arrow) {
    const step = input.shiftKey ? 10 : 1;
    return { type: 'nudge', dx: arrow[0] * step, dy: arrow[1] * step };
  }
  if (input.shiftKey && input.code === 'Digit1') return { type: 'zoomFit' };
  if (input.key === '?') return { type: 'help' };
  if (input.shiftKey) return null;
  const tool = TOOL_KEYS[key];
  return tool ? { type: 'tool', tool } : null;
}

/** Shortcuts never fire while typing in inputs, textareas, selects or editable content (spec section 25). */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return true;
  return (
    target.isContentEditable ||
    target.closest('[contenteditable]:not([contenteditable="false"])') !== null
  );
}

/** Keys pressed in an open menu (e.g. the context menu) navigate or close it; they are not editor shortcuts. */
export function isMenuTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest('[role="menu"]') !== null;
}

/** Space activates focused buttons, links and other controls, so it only pans when no control has focus. */
export function isControlTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    isTypingTarget(target) ||
    target.closest(
      'button, a[href], summary, [role="button"], [role="radio"], [role="checkbox"], [role="menuitem"], [role="tab"]',
    ) !== null
  );
}
