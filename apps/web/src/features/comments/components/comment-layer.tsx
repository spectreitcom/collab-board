import { worldToScreen } from '@board/canvas-engine';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';

import { useCanvasStore, useToolStore, useViewportStore } from '~/features/canvas/stores';

import { type CommentAnchor, useCommentComposerStore } from '../composer-store';
import { pinPosition } from '../pin-position';
import { commentThreadsQuery } from '../queries';
import { useCommentEvents } from '../use-comment-events';
import { THREAD_GONE } from '../use-thread-deep-link';
import { CommentComposer } from './comment-composer';
import { CommentPin } from './comment-pin';
import { ThreadPopover } from './thread-popover';

const POPOVER_WIDTH = 320;
const POPOVER_MAX_HEIGHT = 420;
const MARGIN = 8;

export interface CommentLayerProps {
  boardId: string;
  /** "Show comments": false hides every pin (the composer and the thread popover still work). */
  showPins: boolean;
  userId: string;
  /** May write comments (the board is not archived). */
  canComment: boolean;
  /** Board manager: may delete other people's comments. */
  canManage: boolean;
}

/**
 * HTML overlay above the Konva stage (spec 8.3): comment pins at a constant screen size, the composer for a new
 * thread and the open thread's popover. Resolved threads get pins while the open comments panel's filter includes
 * them. It is not part of the stage, so PNG export never includes it. The container lets pointer events through;
 * only pins, the composer and the popover take them.
 */
export function CommentLayer({
  boardId,
  showPins,
  userId,
  canComment,
  canManage,
}: CommentLayerProps) {
  useCommentEvents(boardId);
  const threads = useQuery(commentThreadsQuery(boardId)).data?.items;
  const viewport = useViewportStore((s) => s.viewport);
  const elements = useCanvasStore((s) => s.elements);
  const anchor = useCommentComposerStore((s) => s.anchor);
  const draftId = useCommentComposerStore((s) => s.draftId);
  const openThreadId = useCommentComposerStore((s) => s.openThreadId);
  const closeThread = useCommentComposerStore((s) => s.closeThread);
  const showResolved = useCommentComposerStore((s) => s.panelOpen && s.filter !== 'OPEN');
  const screen = useViewportStore((s) => s.screen);
  const elementsById = useMemo(() => new Map(Object.entries(elements)), [elements]);

  const pins = useMemo(
    () =>
      (threads ?? [])
        .filter((thread) => showResolved || thread.status === 'OPEN')
        .map((thread) => ({ thread, ...pinPosition(thread, elementsById) })),
    [threads, showResolved, elementsById],
  );

  const openThread = openThreadId ? threads?.find((t) => t.id === openThreadId) : undefined;
  const openPin = openThread ? pinPosition(openThread, elementsById) : null;

  const gone = Boolean(openThreadId && threads && !openThread);
  useEffect(() => {
    // Deleted elsewhere (or never existed): a stale id would keep swallowing Escape.
    if (!gone) return;
    closeThread();
    useCommentComposerStore.getState().showNotice(THREAD_GONE);
  }, [gone, closeThread]);

  useDetachOnDelete();
  useCloseComposerWithTool();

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
              active={thread.id === openThreadId}
              onOpen={(id) => useCommentComposerStore.getState().openThread(id)}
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
      {openThread && openPin ? (
        <ThreadPopover
          key={openThread.id}
          thread={openThread}
          position={popoverPosition(worldToScreen(openPin, viewport), screen)}
          userId={userId}
          canComment={canComment}
          canManage={canManage}
          onClose={closeThread}
        />
      ) : null}
      <CommentsNotice />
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

/** The composer belongs to the comment tool: switching to another tool (toolbar, shortcut, Escape) closes it. */
function useCloseComposerWithTool(): void {
  useEffect(
    () =>
      useToolStore.subscribe((state, previous) => {
        if (previous.activeTool === 'comment' && state.activeTool !== 'comment') {
          useCommentComposerStore.getState().close();
        }
      }),
    [],
  );
}

/** Right of the pin (which sits above its point), kept inside the overlay. */
function popoverPosition(
  pin: { x: number; y: number },
  screen: { width: number; height: number },
): { x: number; y: number } {
  const clamp = (value: number, max: number) => Math.max(MARGIN, Math.min(value, max));
  return {
    x: clamp(pin.x + 36, screen.width - POPOVER_WIDTH - MARGIN),
    y: clamp(pin.y - 28, screen.height - POPOVER_MAX_HEIGHT - MARGIN),
  };
}

/** A short message about a comment action that failed. */
function CommentsNotice() {
  const notice = useCommentComposerStore((s) => s.notice);
  return (
    <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center">
      <p
        role="status"
        data-testid="comments-notice"
        className={
          notice ? 'rounded-md bg-foreground px-3 py-1.5 text-xs text-background shadow' : 'sr-only'
        }
      >
        {notice ?? ''}
      </p>
    </div>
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
