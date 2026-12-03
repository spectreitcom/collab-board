import { removeTopics } from '@board/mindmap-engine';

import { showMindMapNotice } from '../history/connect-mindmap-history';
import { useMindMapStore } from '../stores/mindmap-store';
import { canEditMap, edit, editTargets, isFocusRoot } from './mindmap-commands';
import {
  branchesMarkdown,
  type ClipboardMapState,
  duplicateBranches,
  MINDMAP_CLIPBOARD_MIME,
  type PasteResult,
  readPaste,
  writeBranches,
} from './mindmap-clipboard';

/*
 * Copy, cut, paste and duplicate of topics (MM4), shared by the clipboard events, Mod + D and the context menu. Copy
 * works on read-only maps; the others are refused there. Each paste, cut or duplicate is one change (one undo step).
 */

const store = () => useMindMapStore.getState();
const BLOCKED = 'The browser blocked clipboard access. Use Ctrl/⌘ + C, X or V instead.';

function mapState(): ClipboardMapState | null {
  const { session, topics, relationships, boundaries, summaries } = store();
  return session
    ? { boardId: session.boardId, topics, relationships, boundaries, summaries }
    : null;
}

/** The selected topics without the central topic (it is never cut or removed). */
function withoutRoot(ids: readonly string[]): string[] {
  const rootId = store().session?.boardId;
  return ids.filter((id) => id !== rootId);
}

/** Writes the selected branches to a copy event's data; false when nothing is selected (the browser keeps it). */
export function copySelectionTo(data: Pick<DataTransfer, 'setData'>): boolean {
  const state = mapState();
  if (!state || store().editing) return false;
  return writeBranches(data, state, editTargets());
}

/** Copies the selected branches (not the central topic), then removes them in one change. */
export function cutSelectionTo(data: Pick<DataTransfer, 'setData'>): boolean {
  const state = mapState();
  const ids = withoutRoot(editTargets());
  if (!state || !canEditMap() || store().editing || ids.length === 0) return false;
  if (!writeBranches(data, state, ids)) return false;
  return removeSelected(ids);
}

const removeSelected = (ids: readonly string[]) =>
  edit((tree) => removeTopics(tree, ids, store().settings?.layout ?? 'MAP'));

/** Applies a paste or duplicate, then tells what was left out; a refused one only shows why. */
function applyPaste(result: PasteResult): boolean {
  if (result === null) return false;
  if ('error' in result) {
    showMindMapNotice(result.error);
    return true;
  }
  if (!edit(() => result.edit)) return false;
  if (result.notice) showMindMapNotice(result.notice);
  return true;
}

/**
 * Pastes a paste event's data under the primary selection (the focus topic or the root when nothing is selected).
 * False when there is nothing to paste, the map is read-only or a title is being edited (the browser then pastes into
 * its field).
 */
export function pasteFrom(data: Pick<DataTransfer, 'getData'>): boolean {
  const state = mapState();
  const { editing, primary, focusId } = store();
  if (!state || !canEditMap() || editing) return false;
  return applyPaste(readPaste(data, state, primary ?? focusId));
}

/** Mod + D: copies of the selected branches right after the primary topic (not of the focus topic). */
export function duplicateSelection(): boolean {
  const state = mapState();
  const { primary, editing } = store();
  if (!state || !canEditMap() || editing || primary === null || isFocusRoot(primary)) return false;
  const ids = editTargets().filter((id) => !isFocusRoot(id));
  return applyPaste(duplicateBranches(state, ids, primary));
}

/**
 * Runs the browser's copy command and writes the selection in its `copy` event (all browsers allow it from a click,
 * without a permission prompt). False when the command is not available or nothing was written.
 */
function copyByCommand(): boolean {
  if (typeof document === 'undefined' || typeof document.execCommand !== 'function') return false;
  let written = false;
  const onCopy = (event: ClipboardEvent) => {
    if (!event.clipboardData) return;
    written = copySelectionTo(event.clipboardData);
    if (!written) return;
    event.preventDefault();
    event.stopImmediatePropagation(); // the editor's own copy listener must not write again
  };
  document.addEventListener('copy', onCopy, { capture: true });
  try {
    document.execCommand('copy');
  } catch {
    written = false;
  } finally {
    document.removeEventListener('copy', onCopy, { capture: true });
  }
  return written;
}

/** Copy from the context menu: the copy command, else the Markdown through the async Clipboard API. */
export async function copyFromMenu(): Promise<boolean> {
  if (copyByCommand()) return true;
  const state = mapState();
  const text = state && branchesMarkdown(state, editTargets());
  if (!text) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    showMindMapNotice(BLOCKED);
    return false;
  }
}

/** Cut from the context menu: copied first; the topics are removed only once the clipboard has them. */
export async function cutFromMenu(): Promise<boolean> {
  const ids = withoutRoot(editTargets());
  if (!canEditMap() || ids.length === 0) return false;
  if (!(await copyFromMenu())) return false;
  return removeSelected(ids);
}

/**
 * Paste from the context menu: reads the system clipboard through the async Clipboard API (the browser may ask for
 * permission) — the mind map JSON where the browser exposes it, else the text.
 */
export async function pasteFromMenu(): Promise<boolean> {
  if (!canEditMap()) return false;
  const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
  try {
    if (!clipboard) throw new Error('No clipboard');
    const data = new Map<string, string>();
    if (typeof clipboard.read === 'function') {
      for (const item of await clipboard.read()) {
        for (const type of [MINDMAP_CLIPBOARD_MIME, 'text/plain']) {
          if (item.types.includes(type) && !data.has(type))
            data.set(type, await (await item.getType(type)).text());
        }
      }
    } else data.set('text/plain', await clipboard.readText());
    return pasteFrom({ getData: (type) => data.get(type) ?? '' });
  } catch {
    showMindMapNotice(BLOCKED);
    return false;
  }
}
