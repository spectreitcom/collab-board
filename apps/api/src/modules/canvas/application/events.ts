import type { CommittedBoardOperation } from '@board/contracts';
import type { IEvent } from '@nestjs/cqrs';

/**
 * CanvasOperationsApplied (spec 10.12): an operation batch was committed. Published in-process after the transaction
 * committed; the Collaboration module broadcasts it to the board room. The journal stays the durable record (clients
 * recover missed batches from it), so in-process delivery is sufficient.
 */
export class CanvasOperationsAppliedEvent implements IEvent {
  constructor(
    readonly boardId: string,
    readonly operation: CommittedBoardOperation,
  ) {}
}
