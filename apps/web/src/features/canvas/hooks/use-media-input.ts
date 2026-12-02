import { screenToWorld } from '@board/canvas-engine';
import { type DragEvent, useEffect } from 'react';

import { isSupportedImage } from '~/lib/assets/asset-upload';

import { copySelection, cutSelection, parseClipboard } from '../model/clipboard';
import { canEdit } from '../model/editor-commands';
import { insertImages, insertLink } from '../services/media';
import { pasteFiles, pasteText } from '../services/paste';
import { useViewportStore } from '../stores';
import { isTypingTarget } from './shortcuts';

/**
 * Clipboard (spec 25): Ctrl/⌘ + C / X copy or cut the selection; Ctrl/⌘ + V pastes copied elements at the pointer,
 * uploads pasted images, turns a pasted URL into a link card (or a video) and other text into a text box. Text fields
 * keep their own clipboard.
 */
export function useClipboard(): void {
  useEffect(() => {
    const onCopy = (event: ClipboardEvent) => {
      if (isTypingTarget(event.target) || !event.clipboardData || hasTextSelection()) return;
      if (copySelection(event.clipboardData)) event.preventDefault();
    };
    const onCut = (event: ClipboardEvent) => {
      if (isTypingTarget(event.target) || !event.clipboardData || hasTextSelection()) return;
      if (cutSelection(event.clipboardData)) event.preventDefault();
    };
    const onPaste = (event: ClipboardEvent) => {
      if (isTypingTarget(event.target) || !canEdit() || !event.clipboardData) return;
      const data = event.clipboardData;
      const text = data.getData('text/plain');
      // Copied elements first, then images, then the text itself (link card or text box).
      const pasted =
        parseClipboard(text) !== null
          ? pasteText(text)
          : pasteFiles([...data.files]) || pasteText(text);
      if (pasted) event.preventDefault();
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

/** Text selected on the page (e.g. in a dialog) is copied as text, not as elements. */
function hasTextSelection(): boolean {
  const selection = window.getSelection();
  return selection !== null && !selection.isCollapsed && selection.toString().length > 0;
}

function worldAt(event: DragEvent<HTMLElement>) {
  const bounds = event.currentTarget.getBoundingClientRect();
  return screenToWorld(
    { x: event.clientX - bounds.left, y: event.clientY - bounds.top },
    useViewportStore.getState().viewport,
  );
}

/** Drag and drop of image files and links onto the canvas: accepts the drag. */
export function onMediaDragOver(event: DragEvent<HTMLElement>): void {
  if (!canEdit()) return;
  const types = [...event.dataTransfer.types];
  if (types.includes('Files') || types.includes('text/uri-list')) {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }
}

/** Drop of image files (uploaded) or a link (card), placed at the drop point. */
export function onMediaDrop(event: DragEvent<HTMLElement>): void {
  if (!canEdit()) return;
  event.preventDefault();
  const at = worldAt(event);
  const files = [...event.dataTransfer.files].filter(isSupportedImage);
  if (files.length > 0) {
    void insertImages(files, at);
    return;
  }
  const url =
    event.dataTransfer.getData('text/uri-list').split('\n')[0]?.trim() ||
    event.dataTransfer.getData('text/plain');
  if (url) void insertLink(url, at);
}
