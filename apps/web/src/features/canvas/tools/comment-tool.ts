import { type CommentAnchor, useCommentComposerStore } from '~/features/comments/composer-store';

import { useCanvasStore } from '../stores';
import type { CanvasTool, ToolContext } from './types';

export interface OpenComposerAction {
  type: 'open-composer';
  anchor: CommentAnchor;
}

export interface CommentTool extends CanvasTool {
  onPointerDown(ctx: ToolContext): OpenComposerAction;
}

/**
 * Tool C (spec 8.3): a click anchors a new thread to the topmost element under the pointer (the stage's hit test,
 * locked elements included) as an offset from its position, or to the board point on empty canvas, and opens the
 * composer there.
 */
export const commentTool: CommentTool = {
  id: 'comment',
  cursor: 'crosshair',
  onPointerDown(ctx) {
    const element = ctx.targetId ? useCanvasStore.getState().elements[ctx.targetId] : undefined;
    const anchor: CommentAnchor = element
      ? { elementId: element.id, x: ctx.world.x - element.x, y: ctx.world.y - element.y }
      : { elementId: null, x: ctx.world.x, y: ctx.world.y };
    // A composer still open here holds a draft (an empty one closes when the canvas takes the focus): move it.
    const composer = useCommentComposerStore.getState();
    if (composer.anchor) composer.moveTo(anchor);
    else composer.open(anchor);
    return { type: 'open-composer', anchor };
  },
  onPointerMove() {},
  onPointerUp() {},
};
