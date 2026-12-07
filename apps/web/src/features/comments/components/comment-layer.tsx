import { worldToScreen } from '@board/canvas-engine';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';

import { useCanvasStore, useToolStore, useViewportStore } from '~/features/canvas/stores';

import { type CommentAnchor, useCommentComposerStore } from '../composer-store';
import { pinPosition } from '../pin-position';
import { commentThreadsQuery } from '../queries';
import { useCommentEvents } from '../use-comment-events';
import { CommentComposer } from './comment-composer';
import { CommentPin } from './comment-pin';

export interface CommentLayerProps {
  boardId: string;
  /** "Show comments": false hides every pin (the composer still works). */
  showPins: boolean;
  /** Resolved threads get pins too (the comments panel's filter includes them). */
  showResolved?: boolean;
  /** The thread whose pin is highlighted. */
  activeThreadId?: string | null;
  onOpenThread?: (threadId: string) => void;
}

/**
 * HTML overlay above the Konva stage (spec 8.3): comment pins at a constant screen size and the composer for a new
 * thread. It is not part of the stage, so PNG export never includes it. The container lets pointer events through;
 * only pins and the composer take them.
 */
export function CommentLayer({
  boardId,
  showPins,
  showResolved = false,
  activeThreadId = null,
  onOpenThread,
}: CommentLayerProps) {
  useCommentEvents(boardId);
  const threads = useQuery(commentThreadsQuery(boardId)).data?.items;
  const viewport = useViewportStore((s) => s.viewport);
  const elements = useCanvasStore((s) => s.elements);
  const anchor = useCommentComposerStore((s) => s.anchor);
  const draftId = useCommentComposerStore((s) => s.draftId);
  const elementsById = useMemo(() => new Map(Object.entries(elements)), [elements]);

  const pins = useMemo(
    () =>
      (threads ?? [])
        .filter((thread) => showResolved || thread.status === 'OPEN')
        .map((thread) => ({ thread, ...pinPosition(thread, elementsById) })),
    [threads, showResolved, elementsById],
  );

  useDetachOnDelete();

  return (
    <div
      data-testid="comment-layer"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      {showPins
        ? pins.map(({ thread, x, y, detached }) => (
            <CommentPin
              key={thread.id}
              thread={thread}
              position={worldToScreen({ x, y }, viewport)}
              detached={detached}
              active={thread.id === activeThreadId}
              onOpen={(id) => onOpenThread?.(id)}
            />
          ))
        : null}
      {anchor ? (
        <CommentComposer
          key={draftId}
          boardId={boardId}
          anchor={anchor}
          position={worldToScreen(anchorPoint(anchor, elementsById), viewport)}
          onPosted={() => {
            useCommentComposerStore.getState().close();
            // Like the create tools: back to select once the thread exists.
            useToolStore.getState().setTool('select');
          }}
          onCancel={() => useCommentComposerStore.getState().close()}
        />
      ) : null}
    </div>
  );
}

/**
 * Keeps the open composer attached while its element moves; when the element is deleted, the new thread becomes a free
 * pin at the element's last position.
 */
function useDetachOnDelete(): void {
  useEffect(
    () =>
      useCanvasStore.subscribe((state, previous) => {
        const composer = useCommentComposerStore.getState();
        const elementId = composer.anchor?.elementId;
        if (!composer.anchor || !elementId || state.elements[elementId]) return;
        const last = previous.elements[elementId];
        if (!last) return;
        composer.moveTo({
          elementId: null,
          x: last.x + composer.anchor.x,
          y: last.y + composer.anchor.y,
        });
      }),
    [],
  );
}

/** Board point of an anchor; an anchor whose element is missing stays at its stored values. */
function anchorPoint(
  anchor: CommentAnchor,
  elementsById: ReadonlyMap<string, { x: number; y: number }>,
): { x: number; y: number } {
  const element = anchor.elementId ? elementsById.get(anchor.elementId) : undefined;
  return element
    ? { x: element.x + anchor.x, y: element.y + anchor.y }
    : { x: anchor.x, y: anchor.y };
}
