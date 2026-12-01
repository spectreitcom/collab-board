import type { Point } from '@board/canvas-engine';

import type { ToolId } from '../stores';

export interface ToolContext {
  /** Pointer in canvas (screen) pixels. */
  screen: Point;
  /** Pointer in world coordinates. */
  world: Point;
  shiftKey: boolean;
  altKey: boolean;
  /** Element under the pointer, if any. */
  targetId: string | null;
}

/** Each tool encapsulates its interaction behaviour (spec section 24). */
export interface CanvasTool {
  id: ToolId;
  cursor: string;
  onPointerDown(context: ToolContext): void;
  onPointerMove(context: ToolContext): void;
  onPointerUp(context: ToolContext): void;
  onActivate?(): void;
  onDeactivate?(): void;
}
