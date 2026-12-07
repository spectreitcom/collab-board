import type { CanvasElement } from '@board/contracts';
import { Inject, Logger } from '@nestjs/common';
import { EventsHandler, type IEventHandler } from '@nestjs/cqrs';

import { CanvasOperationsAppliedEvent } from '../../canvas/application';
import { COMMENT_THREAD_REPOSITORY, type CommentThreadRepository } from '../domain';
import { CommentWriter } from './comment-writer';

/**
 * Keeps pins of deleted elements visible (design "Elements deleted under a thread"): a thread whose element was deleted
 * stores the element position plus its offset in `detachedX/Y`; restoring the element clears them. Runs after the
 * canvas transaction committed and never fails the canvas operation: errors are logged (a missed update falls back
 * to the last stored position). Mind maps never reach this path with threads, so they need no special case.
 */
@EventsHandler(CanvasOperationsAppliedEvent)
export class DetachThreadsOfDeletedElements implements IEventHandler<CanvasOperationsAppliedEvent> {
  private readonly logger = new Logger(DetachThreadsOfDeletedElements.name);

  constructor(
    @Inject(COMMENT_THREAD_REPOSITORY) private readonly threads: CommentThreadRepository,
    private readonly writer: CommentWriter,
  ) {}

  async handle({ boardId, operation }: CanvasOperationsAppliedEvent): Promise<void> {
    const deleted = new Map<string, CanvasElement>();
    const live = new Set<string>();
    for (const element of operation.elements) {
      if (element.deletedAt !== null) deleted.set(element.id, element);
      else live.add(element.id);
    }
    const restored = new Set(
      operation.operations
        .filter((op) => op.type === 'RESTORE_ELEMENT' && live.has(op.elementId))
        .map((op) => op.elementId),
    );
    if (deleted.size === 0 && restored.size === 0) return;
    try {
      // Reloads and reapplies on a thread version conflict (a concurrent comment write).
      await this.writer.transact(async () => {
        const threads = await this.threads.findAttachedTo(boardId, [
          ...deleted.keys(),
          ...restored,
        ]);
        for (const thread of threads) {
          const element = thread.elementId ? deleted.get(thread.elementId) : undefined;
          if (element) {
            if (thread.detachedX !== null) continue;
            thread.detach(element.x + thread.x, element.y + thread.y);
          } else {
            if (thread.detachedX === null) continue;
            thread.reattach();
          }
          await this.writer.commit(thread);
        }
      });
    } catch (error) {
      this.logger.error(
        `Could not update comment threads of board ${boardId} after revision ${operation.revision}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
