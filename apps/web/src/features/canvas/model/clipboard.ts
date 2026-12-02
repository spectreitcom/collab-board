import { type CanvasElement, CanvasElementSchema } from '@board/contracts';
import { type Point, unionRects } from '@board/canvas-engine';
import { z } from 'zod';

import { useCanvasStore, useSelectionStore } from '../stores';
import { canEdit, cloneElements, deleteSelection, selectedElements } from './editor-commands';
import { frameMembership, occupiedRect, selectionRoots, withDescendants } from './hierarchy';

/*
 * Copy, cut and paste (spec 25: Ctrl/⌘ + C / V). Elements travel through the system clipboard as JSON, so they can be
 * pasted on another board or in another tab. Pasted elements get new ids; references to elements that were not
 * copied are dropped (connector ends become free, members outside a copied group or frame become top-level).
 */

/** Marker of clipboard content written by the editor. */
export const CLIPBOARD_MIME = 'web application/x-board-elements';
const CLIPBOARD_KIND = 'board-elements';
const PASTE_OFFSET = 24;

const ClipboardSchema = z.object({
  kind: z.literal(CLIPBOARD_KIND),
  version: z.literal(1),
  boardId: z.string(),
  elements: z.array(CanvasElementSchema).min(1).max(2_000),
});
type ClipboardContent = z.infer<typeof ClipboardSchema>;

/** Serialized selection (with the members of selected groups and frames), or null when nothing is selected. */
export function serializeSelection(): string | null {
  const { elements, order, session } = useCanvasStore.getState();
  const selected = selectedElements();
  if (!session || selected.length === 0) return null;
  const ids = withDescendants(
    elements,
    selectionRoots(
      elements,
      selected.map((e) => e.id),
    ),
  );
  const content: ClipboardContent = {
    kind: CLIPBOARD_KIND,
    version: 1,
    boardId: session.boardId,
    elements: order.filter((id) => ids.has(id)).map((id) => elements[id]!),
  };
  return JSON.stringify(content);
}

export function parseClipboard(text: string): ClipboardContent | null {
  if (!text.includes(CLIPBOARD_KIND)) return null;
  try {
    const result = ClipboardSchema.safeParse(JSON.parse(text));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

/** Writes the selection to a copy/cut event; returns whether anything was copied. */
export function copySelection(data: DataTransfer): boolean {
  const text = serializeSelection();
  if (!text) return false;
  data.setData('text/plain', text);
  data.setData(CLIPBOARD_MIME, text);
  return true;
}

export function cutSelection(data: DataTransfer): boolean {
  if (!canEdit() || !copySelection(data)) return false;
  deleteSelection();
  return true;
}

/**
 * Pastes copied elements: centred on `at` (the pointer) when given, otherwise next to the originals on the same
 * board (or in the middle of the view on another board). Returns the pasted top-level items (selected).
 */
export function pasteElements(
  content: ClipboardContent,
  at: Point | null,
  viewCentre: Point,
): string[] {
  const { session, elements } = useCanvasStore.getState();
  if (!session?.canEdit) return [];
  const originals = content.elements;
  const ids = new Set(originals.map((e) => e.id));
  // Members whose container was not copied are pasted as top-level items.
  const loose = originals.map((e): CanvasElement =>
    e.parentId !== null && !ids.has(e.parentId) ? { ...e, parentId: null } : e,
  );
  const map = Object.fromEntries(loose.map((e) => [e.id, e]));
  const bounds = unionRects(
    loose.flatMap((e) => {
      const rect = e.type === 'GROUP' ? null : occupiedRect(map, e.id);
      return rect ? [rect] : [];
    }),
  );
  if (!bounds) return [];
  const sameBoard = content.boardId === session.boardId && originals.some((e) => elements[e.id]);
  const target = at ?? (sameBoard ? null : viewCentre);
  const offset = target
    ? { x: target.x - (bounds.x + bounds.width / 2), y: target.y - (bounds.y + bounds.height / 2) }
    : { x: PASTE_OFFSET, y: PASTE_OFFSET };
  const copies = cloneElements(loose, offset, 'detach').map((c) => c.element);
  if (copies.length === 0) return [];
  const roots = copies.filter((c) => c.parentId === null).map((c) => c.id);
  // Items pasted into a frame join it.
  const withCopies = { ...elements, ...Object.fromEntries(copies.map((c) => [c.id, c])) };
  const membership = frameMembership(withCopies, useCanvasStore.getState().order, roots);
  useCanvasStore
    .getState()
    .add(copies.map((c) => (membership.has(c.id) ? { ...c, parentId: membership.get(c.id)! } : c)));
  useSelectionStore.getState().select(roots);
  return roots;
}
