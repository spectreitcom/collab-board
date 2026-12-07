import {
  type CommentThread,
  type CommentThreadDeleted,
  type CommentThreadUpserted,
  type OperationCommitted,
  ServerEvent,
} from '@board/contracts';
import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { EventsHandler, type IEventHandler, QueryBus } from '@nestjs/cqrs';

import {
  type DeliveredEvent,
  OUTBOX_HANDLER_REGISTRY,
  type OutboxHandlerRegistry,
} from '../../../shared/application';
import { CanvasOperationsAppliedEvent } from '../../canvas/application';
import {
  CommentThreadChangedEvent,
  GetCommentThreadForBroadcastQuery,
} from '../../comments/application';
import { CollaborationService } from './collaboration.service';
import { REALTIME_ROOMS, type RealtimeRooms } from './ports';

/**
 * Broadcasts committed batches to the board room (spec 11 step 17), the sender included: every client sees every
 * revision in order and detects gaps. Runs after the transaction committed (the event is published after commit).
 */
@EventsHandler(CanvasOperationsAppliedEvent)
export class BroadcastCommittedOperations implements IEventHandler<CanvasOperationsAppliedEvent> {
  constructor(@Inject(REALTIME_ROOMS) private readonly rooms: RealtimeRooms) {}

  handle(event: CanvasOperationsAppliedEvent): void {
    this.rooms.emitToBoard(event.boardId, ServerEvent.committed, {
      boardId: event.boardId,
      operation: event.operation,
    } satisfies OperationCommitted);
  }
}

/**
 * Broadcasts comment thread changes to the board room (design "Realtime"), after the comment write committed. Comments
 * stay out of the canvas operation stream: no revision, no journal entry. A thread that vanished before it could be
 * read is announced as deleted.
 */
@EventsHandler(CommentThreadChangedEvent)
export class BroadcastCommentThreadChanges implements IEventHandler<CommentThreadChangedEvent> {
  private readonly logger = new Logger(BroadcastCommentThreadChanges.name);

  constructor(
    @Inject(REALTIME_ROOMS) private readonly rooms: RealtimeRooms,
    private readonly queries: QueryBus,
  ) {}

  async handle({ boardId, threadId, deleted }: CommentThreadChangedEvent): Promise<void> {
    try {
      const thread = deleted
        ? null
        : await this.queries.execute<GetCommentThreadForBroadcastQuery, CommentThread | null>(
            new GetCommentThreadForBroadcastQuery(threadId),
          );
      if (thread) {
        this.rooms.emitToBoard(boardId, ServerEvent.commentThreadUpserted, {
          thread,
        } satisfies CommentThreadUpserted);
      } else {
        this.rooms.emitToBoard(boardId, ServerEvent.commentThreadDeleted, {
          boardId,
          threadId,
        } satisfies CommentThreadDeleted);
      }
    } catch (error) {
      this.logger.error(
        `Could not broadcast comment thread ${threadId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}

/** Board events after which access of connections on that board is re-checked. */
const BOARD_EVENTS = [
  'boards.board-visibility-changed',
  'boards.board-archived',
  'boards.board-restored',
  'boards.board-deleted',
  'boards.board-permission-granted',
  'boards.board-permission-changed',
  'boards.board-permission-revoked',
];
/** Workspace events after which access of connections on the workspace's boards is re-checked. */
const WORKSPACE_EVENTS = [
  'workspaces.member-removed',
  'workspaces.member-role-changed',
  'workspaces.ownership-transferred',
  'workspaces.workspace-deleted',
];

/**
 * Permission changes reach open connections through the outbox (at-least-once; re-checking is idempotent), so a
 * connection that lost access leaves the board room during its session (spec 12, `board:access:revoked`).
 */
@Injectable()
export class RevalidateAccessOnPermissionChanges implements OnModuleInit {
  constructor(
    @Inject(OUTBOX_HANDLER_REGISTRY) private readonly registry: OutboxHandlerRegistry,
    private readonly collaboration: CollaborationService,
  ) {}

  onModuleInit(): void {
    for (const eventType of BOARD_EVENTS) {
      this.registry.register({
        name: `collaboration.revalidate-board-access:${eventType}`,
        eventType,
        handle: (event: DeliveredEvent) =>
          this.collaboration.revalidate({ boardId: event.aggregateId }),
      });
    }
    for (const eventType of WORKSPACE_EVENTS) {
      this.registry.register({
        name: `collaboration.revalidate-workspace-access:${eventType}`,
        eventType,
        handle: (event: DeliveredEvent) =>
          this.collaboration.revalidate({ workspaceId: event.aggregateId }),
      });
    }
  }
}
