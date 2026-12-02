import type { CommittedMindMapOperation } from '@board/contracts';
import type { IEvent } from '@nestjs/cqrs';

/**
 * MindMapOperationsApplied: a mind map operation batch was committed. Published in-process after the transaction
 * committed, for the later live-collaboration step. The journal stays the durable record.
 */
export class MindMapOperationsAppliedEvent implements IEvent {
  constructor(
    readonly boardId: string,
    readonly operation: CommittedMindMapOperation,
  ) {}
}
