import { normalizeUserUrl } from '@board/contracts';
import { screenToWorld } from '@board/canvas-engine';
import { type DragEvent, useEffect } from 'react';

import { canEdit } from '../model/editor-commands';
import { insertImages, insertLink, isSupportedImage } from '../services/media';
import { useViewportStore } from '../stores';
import { isTypingTarget } from './shortcuts';

/** Ctrl/⌘ + V: images from the clipboard are uploaded, a pasted URL becomes a link card (or a video). */
export function usePasteMedia(): void {
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (isTypingTarget(event.target) || !canEdit() || !event.clipboardData) return;
      const files = [...event.clipboardData.files].filter(isSupportedImage);
      if (files.length > 0) {
        event.preventDefault();
        void insertImages(files);
        return;
      }
      const text = event.clipboardData.getData('text/plain');
      if (normalizeUserUrl(text)) {
        event.preventDefault();
        void insertLink(text);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);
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
