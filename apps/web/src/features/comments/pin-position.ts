import type { CommentThread } from '@board/contracts';

export interface PinPosition {
  x: number;
  y: number;
  /** The thread was attached to an element that no longer exists. */
  detached: boolean;
}

type PinThread = Pick<CommentThread, 'elementId' | 'x' | 'y' | 'detachedX' | 'detachedY'>;

/** Board position of a thread's pin. */
export function pinPosition(
  thread: PinThread,
  elementsById: ReadonlyMap<string, { x: number; y: number }>,
): PinPosition {
  if (thread.elementId === null) return { x: thread.x, y: thread.y, detached: false };
  const element = elementsById.get(thread.elementId);
  if (element) return { x: element.x + thread.x, y: element.y + thread.y, detached: false };
  if (thread.detachedX !== null && thread.detachedY !== null) {
    return { x: thread.detachedX, y: thread.detachedY, detached: true };
  }
  return { x: thread.x, y: thread.y, detached: true };
}
