import type { NavigationDirection } from '@board/mindmap-engine';

import type { KeyInput } from '~/features/canvas/hooks/shortcuts';

/** Keyboard actions of the mind map editor (spec "Keyboard", XMind-like). */
export type MindMapAction =
  | { type: 'addChild' }
  | { type: 'addSibling'; where: 'after' | 'before' }
  | { type: 'insertParent' }
  /** `text` replaces the title (a printable key); undefined keeps it (F2, Space, dead keys, IME input). */
  | { type: 'startEdit'; text: string | undefined }
  | { type: 'commitEdit' }
  | { type: 'cancelEdit' }
  | { type: 'commitAndAddChild' }
  | { type: 'navigate'; direction: NavigationDirection }
  | { type: 'moveAmongSiblings'; dir: -1 | 1 }
  | { type: 'indent' }
  | { type: 'outdent' }
  | { type: 'toggleCollapse' }
  | { type: 'expandAll' }
  | { type: 'delete' }
  | { type: 'deleteKeepChildren' }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'toggleView' }
  | { type: 'selectRoot' }
  /** Priority marker 1–9 on the selected topics; 0 removes it. */
  | { type: 'setPriority'; priority: number }
  | { type: 'openNote' }
  | { type: 'editLabels' }
  | { type: 'editHyperlink' }
  /** Opens (or focuses) the search bar. */
  | { type: 'search' }
  /** Relationship tool from the primary topic: the next click on a topic creates the relationship. */
  | { type: 'startRelationship' }
  | { type: 'addBoundary' }
  | { type: 'addSummary' }
  /** Escape outside a text field: ends the relationship tool, then zen, then the focus (one per press). */
  | { type: 'escape' }
  /** Focus (drill down) on the primary topic; on the focus topic itself (or the root) the focus ends. */
  | { type: 'toggleFocus' }
  | { type: 'toggleZen' }
  /** Mod + C / X / V: the browser then fires its clipboard event, which does the work (`use-mindmap-keyboard`). */
  | { type: 'copy' }
  | { type: 'cut' }
  | { type: 'paste' }
  | { type: 'duplicate' };

export interface MindMapKeyInput extends KeyInput {
  /** A topic title is being edited (the keys go to its textarea). */
  editing: boolean;
  /** `KeyboardEvent.isComposing`: an IME composition is in progress. */
  isComposing: boolean;
  /** `Mod` is ⌘ on macOS and Ctrl elsewhere. */
  isMac: boolean;
}

const ARROWS: Record<string, NavigationDirection> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
};

/** Keys that start editing without a character: the text arrives through the textarea (dead keys, IME). */
const COMPOSING_KEYS = new Set(['Dead', 'Process']);

function resolveWhileEditing(input: MindMapKeyInput): MindMapAction | null {
  // The textarea handles everything else: text, caret movement, its own undo, Shift + Enter line breaks.
  if (input.isComposing || input.ctrlKey || input.metaKey || input.altKey) return null;
  if (input.key === 'Escape') return { type: 'cancelEdit' };
  if (input.key === 'Enter' && !input.shiftKey) return { type: 'commitEdit' };
  if (input.key === 'Tab' && !input.shiftKey) return { type: 'commitAndAddChild' };
  return null;
}

/** Printable ASCII: a character of a Latin layout (QWERTY, AZERTY, Dvorak…), which then decides on its own. */
const LATIN_KEY = /^[\x20-\x7e]$/;

/**
 * Whether the letter of a Mod shortcut was pressed: by the reported character, or — on layouts whose letter keys
 * report non-Latin characters (Cyrillic, Greek…) — by the physical key, as browsers match their own shortcuts.
 */
function isLetter(input: MindMapKeyInput, letter: string): boolean {
  return isKey(input, letter, `Key${letter.toUpperCase()}`);
}

/** `isLetter` for any character: the reported Latin character, else the physical key `code`. */
function isKey(input: MindMapKeyInput, character: string, code: string): boolean {
  if (LATIN_KEY.test(input.key)) return input.key.toLowerCase() === character;
  return input.key.length === 1 && input.code === code;
}

/**
 * The digit of a Mod + digit shortcut: by the reported character, or by the physical key of the digit row (AZERTY
 * reports `&`, `é`… without Shift) — not with Shift on other layouts (Mod + Shift + 3 is a screenshot on macOS).
 */
function digitOf(input: MindMapKeyInput): number | null {
  if (/^[0-9]$/.test(input.key)) return Number(input.key);
  const code = /^Digit([0-9])$/.exec(input.code);
  return code && !input.shiftKey ? Number(code[1]) : null;
}

function resolveMod(input: MindMapKeyInput): MindMapAction | null {
  // Option changes the reported character on macOS (Option + / is ÷), so the slash is also matched by its key code
  // (not with Shift: that is `?` on US layouts, while layouts with a shifted slash report `key: '/'`).
  const slash = input.key === '/' || (input.code === 'Slash' && !input.shiftKey);
  if (input.altKey) return slash ? { type: 'expandAll' } : null;
  if (isLetter(input, 'z')) return { type: input.shiftKey ? 'redo' : 'undo' };
  if (isLetter(input, 'y') && !input.shiftKey) return { type: 'redo' };
  if (input.key === 'Enter') return { type: input.shiftKey ? 'openNote' : 'insertParent' };
  if (slash) return { type: 'toggleCollapse' };
  if (input.shiftKey && isLetter(input, 'o')) return { type: 'toggleView' };
  // Mod + L (address bar) and Mod + K (search bar in Firefox) are kept from the browser by `preventDefault`.
  if (!input.shiftKey && isLetter(input, 'l')) return { type: 'editLabels' };
  if (!input.shiftKey && isLetter(input, 'k')) return { type: 'editHyperlink' };
  // The map is drawn on a canvas, so the browser's find cannot see its topics.
  if (!input.shiftKey && isLetter(input, 'f')) return { type: 'search' };
  // Not F6 (the spec's key): every browser moves the focus to the address bar with it. Mod + Shift + F has no default
  // in Chrome, Firefox and Safari on Windows / Linux; on macOS Firefox (full screen) and Chrome (always show the
  // toolbar in full screen) bind it to a menu item, which `preventDefault` is expected to keep from the browser — to
  // be verified manually in those browsers.
  if (input.shiftKey && isLetter(input, 'f')) return { type: 'toggleFocus' };
  // Mod + Shift + . : the period key (`>` with Shift on US layouts), or a `.` typed with Shift (AZERTY).
  if (input.shiftKey && (input.code === 'Period' || input.key === '.'))
    return { type: 'toggleZen' };
  // Mod + R (reload in every browser) and Mod + Shift + B (Chrome: bookmarks bar, Firefox: library, Safari: favourites
  // bar) are kept from the browser by `preventDefault`; Mod + Shift + R (hard reload) stays with it. Mod + B is left
  // for bold. Mod + ] is "forward" in macOS browsers, also kept by `preventDefault`; not with Shift (next tab).
  if (!input.shiftKey && isLetter(input, 'r')) return { type: 'startRelationship' };
  if (input.shiftKey && isLetter(input, 'b')) return { type: 'addBoundary' };
  if (!input.shiftKey && isKey(input, ']', 'BracketRight')) return { type: 'addSummary' };
  // Copy, cut and paste go through the browser's clipboard events; Mod + D (bookmark the page) is kept from the
  // browser by `preventDefault`. Not with Shift: paste as plain text, bookmark all tabs.
  if (!input.shiftKey && isLetter(input, 'c')) return { type: 'copy' };
  if (!input.shiftKey && isLetter(input, 'x')) return { type: 'cut' };
  if (!input.shiftKey && isLetter(input, 'v')) return { type: 'paste' };
  if (!input.shiftKey && isLetter(input, 'd')) return { type: 'duplicate' };
  const priority = digitOf(input);
  if (priority !== null) return { type: 'setPriority', priority };
  // Not Mod + Shift + Backspace: on macOS that opens the browser's clear-history dialog.
  return null; // other Mod shortcuts stay with the browser
}

/**
 * Maps a key press in the mind map editor to an action (pure: the platform comes in as `isMac`). A printable key is a
 * one-character `key`; Ctrl + Alt with a printable key is AltGr on Windows and Option + key on macOS types a
 * character, so both start editing with that character rather than acting as shortcuts. Plain Alt + letter on Windows
 * and Linux types nothing (it is a menu accelerator), so it is ignored.
 */
export function resolveMindMapShortcut(input: MindMapKeyInput): MindMapAction | null {
  if (input.editing) return resolveWhileEditing(input);

  const mod = input.isMac ? input.metaKey : input.ctrlKey;
  const printable = input.key.length === 1;
  const altGr = !input.isMac && input.ctrlKey && input.altKey && printable && input.key !== '/';
  if (input.isComposing || COMPOSING_KEYS.has(input.key))
    return { type: 'startEdit', text: undefined };
  if (mod && !altGr) return resolveMod(input);
  // Ctrl on macOS and the Windows / Super key elsewhere are not editor modifiers.
  if (!altGr && (input.isMac ? input.ctrlKey : input.metaKey)) return null;

  const arrow = ARROWS[input.key];
  if (arrow) {
    if (input.shiftKey) return null;
    if (!input.altKey) return { type: 'navigate', direction: arrow };
    if (arrow === 'up' || arrow === 'down')
      return { type: 'moveAmongSiblings', dir: arrow === 'up' ? -1 : 1 };
    return { type: arrow === 'right' ? 'indent' : 'outdent' };
  }
  if (input.key === ' ' || input.key === 'F2') return { type: 'startEdit', text: undefined };
  if (input.altKey && !input.isMac && !altGr) return null;
  if (printable) return { type: 'startEdit', text: input.key };
  if (input.altKey) return null;

  switch (input.key) {
    case 'Tab':
      return input.shiftKey ? null : { type: 'addChild' };
    case 'Enter':
      return { type: 'addSibling', where: input.shiftKey ? 'before' : 'after' };
    case 'Delete':
    case 'Backspace':
      return { type: input.shiftKey ? 'deleteKeepChildren' : 'delete' };
    case 'Home':
      return { type: 'selectRoot' };
    case 'Escape':
      return { type: 'escape' };
    default:
      return null;
  }
}

/**
 * Keyboard shortcuts for the help dialog, in the canvas dialog's format. `Mod` is ⌘ on macOS and Ctrl elsewhere. `?`
 * types a character when a topic is selected (printable keys start editing), so the dialog opens from its toolbar
 * button, or with `?` when nothing is selected.
 */
export const MINDMAP_SHORTCUT_SECTIONS: {
  title: string;
  items: [keys: string, action: string][];
}[] = [
  {
    title: 'Topics',
    items: [
      ['Tab', 'Add a child topic'],
      ['Enter', 'Add a sibling below (on the central topic: a child)'],
      ['Shift + Enter', 'Add a sibling above'],
      ['Mod + Enter', 'Insert a parent topic'],
      ['Delete / Backspace', 'Delete the topic and its subtopics'],
      ['Shift + Delete / Backspace', 'Delete the topic only, keeping its subtopics'],
    ],
  },
  {
    title: 'Editing',
    items: [
      ['Any character', 'Start typing a new title'],
      ['F2 / Space', 'Edit the title'],
      ['Enter', 'Finish editing'],
      ['Shift + Enter', 'New line (while editing)'],
      ['Escape', 'Cancel editing'],
      ['Tab', 'Finish editing and add a child topic'],
    ],
  },
  {
    title: 'Clipboard',
    items: [
      ['Mod + C', 'Copy the selected topics with their subtopics'],
      ['Mod + X', 'Cut the selected topics'],
      ['Mod + V', 'Paste under the selected topic (copied topics, or text as an outline)'],
      ['Mod + D', 'Duplicate the selected topics'],
    ],
  },
  {
    title: 'Move',
    items: [
      ['Arrow keys', 'Select the topic in that direction'],
      ['Home', 'Select the central (or focused) topic'],
      ['Alt + ↑ / ↓', 'Move the topic up / down among its siblings'],
      ['Alt + →', 'Indent: make it a child of the previous sibling'],
      ['Alt + ←', 'Outdent: make it a sibling of its parent'],
    ],
  },
  {
    title: 'Content',
    items: [
      ['Mod + 1…9', 'Set the priority marker'],
      ['Mod + 0', 'Remove the priority marker'],
      // Not Mod + Shift + N: Chrome keeps it for an incognito window (Firefox and Safari use it too).
      ['Mod + Shift + Enter', 'Open the note'],
      ['Mod + L', 'Edit labels'],
      ['Mod + K', 'Edit the hyperlink'],
    ],
  },
  {
    title: 'Structure',
    items: [
      [
        'Mod + R',
        'Relationship from the selected topic (then click the other topic; Escape cancels)',
      ],
      ['Mod + Shift + B', 'Boundary around the selected sibling topics'],
      ['Mod + ]', 'Summary of the selected sibling topics'],
      ['Double click on the map', 'Add a floating topic'],
      ['Delete / Backspace', 'Delete the selected relationship or boundary'],
    ],
  },
  {
    title: 'View and history',
    items: [
      ['Mod + /', 'Fold / unfold the branch'],
      ['Mod + Alt + /', 'Unfold everything'],
      ['Mod + Shift + O', 'Switch between map and outline'],
      ['Mod + Shift + F', 'Focus on the selected topic (again: show the whole map)'],
      ['Mod + Shift + .', 'Zen mode: hide the toolbar and the side panel'],
      ['Escape', 'Leave the relationship tool, then zen mode, then the focus'],
      ['Mod + F', 'Search titles, notes and labels (Enter / Shift + Enter: next / previous)'],
      ['Mod + Z', 'Undo'],
      ['Mod + Shift + Z', 'Redo'],
      ['Mod + Y', 'Redo'],
      ['?', 'Show shortcuts (when nothing is selected)'],
    ],
  },
];

/** Whether `Mod` is ⌘ (Apple platforms) rather than Ctrl. False during SSR. */
export function isMacPlatform(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
}

/** The resolver input of a keyboard event. */
export function keyInputOf(
  event: Pick<
    KeyboardEvent,
    'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'isComposing' | 'keyCode'
  >,
  editing: boolean,
): MindMapKeyInput {
  return {
    key: event.key,
    code: event.code,
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    shiftKey: event.shiftKey,
    altKey: event.altKey,
    // jsdom and some synthetic events leave it undefined; Safari reports the Enter that ends a composition with
    // `isComposing: false` but key code 229.
    isComposing: event.isComposing === true || event.keyCode === 229,
    editing,
    isMac: isMacPlatform(),
  };
}
