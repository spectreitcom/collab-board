import type { CommentThread } from '@board/contracts';

import { useCanvasStore, useViewportStore } from '~/features/canvas/stores';

import { useCommentComposerStore } from './composer-store';
import { pinPosition } from './pin-position';

/** Pans the viewport so the thread's pin is in the middle of the canvas (zoom unchanged) and opens its popover. */
export function focusThread(thread: CommentThread): void {
  const elements = new Map(Object.entries(useCanvasStore.getState().elements));
  const pin = pinPosition(thread, elements);
  const { viewport, screen, setViewport } = useViewportStore.getState();
  setViewport({
    x: screen.width / 2 - pin.x * viewport.zoom,
    y: screen.height / 2 - pin.y * viewport.zoom,
    zoom: viewport.zoom,
  });
  useCommentComposerStore.getState().openThread(thread.id);
}
