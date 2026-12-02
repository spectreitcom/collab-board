import { normalizeUserUrl } from '@board/contracts';
import type { Point } from '@board/canvas-engine';

import { isSupportedImage } from '~/lib/assets/asset-upload';

import { parseClipboard, pasteElements, serializeSelection } from '../model/clipboard';
import { addTextAt, canEdit } from '../model/editor-commands';
import { useMediaStore } from '../stores';
import { insertImages, insertionPoint, insertLink, pointerWorld } from './media';

/**
 * Pasted text (spec 25): elements copied in the editor are pasted as elements, a URL becomes a link card (or a
 * video), any other text a text box. `at` is the world point to paste at (the pointer when null). Returns whether
 * anything was pasted.
 */
export function pasteText(text: string, at: Point | null = pointerWorld()): boolean {
  if (!canEdit()) return false;
  const copied = parseClipboard(text);
  if (copied) return pasteElements(copied, at, insertionPoint()).length > 0;
  if (normalizeUserUrl(text)) {
    void insertLink(text, at ?? insertionPoint());
    return true;
  }
  return addTextAt(text, at ?? insertionPoint()) !== null;
}

/** Pasted files: supported images are uploaded and placed. Returns whether any was accepted. */
export function pasteFiles(files: readonly File[], at: Point | null = pointerWorld()): boolean {
  const images = files.filter(isSupportedImage);
  if (images.length === 0 || !canEdit()) return false;
  void insertImages(images, at ?? insertionPoint());
  return true;
}

/**
 * Paste from the context menu: reads the system clipboard through the async Clipboard API (the browser may ask for
 * permission) — images first, then text.
 */
export async function pasteFromSystemClipboard(at: Point): Promise<void> {
  if (!canEdit()) return;
  const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
  if (!clipboard) {
    reportClipboardError();
    return;
  }
  try {
    if (typeof clipboard.read === 'function') {
      const items = await clipboard.read();
      const files: File[] = [];
      for (const item of items) {
        const type = item.types.find((t) => t.startsWith('image/'));
        if (type) files.push(new File([await item.getType(type)], 'pasted-image', { type }));
      }
      if (pasteFiles(files, at)) return;
      for (const item of items) {
        if (!item.types.includes('text/plain')) continue;
        const text = await (await item.getType('text/plain')).text();
        if (pasteText(text, at)) return;
      }
      return;
    }
    pasteText(await clipboard.readText(), at);
  } catch {
    reportClipboardError();
  }
}

/** Copy from the context menu: writes the selection to the system clipboard as text. */
export async function copySelectionToSystemClipboard(): Promise<boolean> {
  const text = serializeSelection();
  if (!text) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    reportClipboardError();
    return false;
  }
}

function reportClipboardError(): void {
  const media = useMediaStore.getState();
  media.fail(
    media.start('Clipboard'),
    'The browser blocked clipboard access. Use Ctrl/⌘ + C, X or V instead.',
  );
}
