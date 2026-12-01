import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';

import {
  CLOCK,
  type Clock,
  type DeliveredEvent,
  OUTBOX_HANDLER_REGISTRY,
  type OutboxEventHandler,
  type OutboxHandlerRegistry,
} from '../../../shared/application';
import { BOARD_REPOSITORY, type BoardRepository } from '../domain';

/**
 * "Workspace deletion must revoke access to associated boards" (spec section 8): boards of a deleted workspace are
 * marked deleted. Access is already denied immediately because deleted workspaces have no members for the policy;
 * this makes the state durable. Idempotent — redelivery changes nothing.
 */
@Injectable()
export class DeleteBoardsOfDeletedWorkspace implements OutboxEventHandler, OnModuleInit {
  readonly name = 'boards.delete-boards-of-deleted-workspace';
  readonly eventType = 'workspaces.workspace-deleted';

  constructor(
    @Inject(OUTBOX_HANDLER_REGISTRY) private readonly registry: OutboxHandlerRegistry,
    @Inject(BOARD_REPOSITORY) private readonly boards: BoardRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async handle(event: DeliveredEvent): Promise<void> {
    await this.boards.deleteAllInWorkspace(event.aggregateId, this.clock.now());
  }
}
