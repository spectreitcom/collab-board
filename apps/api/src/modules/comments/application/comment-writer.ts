import type { CommentThread as CommentThreadView } from '@board/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { EventBus } from '@nestjs/cqrs';

import {
  BOARD_DIRECTORY,
  type BoardDirectory,
  OUTBOX,
  type Outbox,
  type OutboxableDomainEvent,
  toIntegrationEvent,
  TRANSACTION_MANAGER,
  type TransactionManager,
} from '../../../shared/application';
import {
  CommentId,
  COMMENT_THREAD_READ_MODEL,
  COMMENT_THREAD_REPOSITORY,
  type CommentThread,
  CommentNotFoundException,
  CommentThreadId,
  CommentThreadNotFoundException,
  type CommentThreadReadModel,
  type CommentThreadRepository,
  CommentThreadVersionConflictException,
  extractMentions,
  stripMentions,
} from '../domain';
import { CommentThreadChangedEvent } from './events';

/** Reloads and reapplies a write this many times when another request changed the thread in between. */
const MAX_ATTEMPTS = 4;

/** Loading, mention filtering and saving shared by the comment commands. */
@Injectable()
export class CommentWriter {
  constructor(
    @Inject(COMMENT_THREAD_REPOSITORY) private readonly threads: CommentThreadRepository,
    @Inject(COMMENT_THREAD_READ_MODEL) private readonly readModel: CommentThreadReadModel,
    @Inject(BOARD_DIRECTORY) private readonly boards: BoardDirectory,
    @Inject(TRANSACTION_MANAGER) private readonly tx: TransactionManager,
    @Inject(OUTBOX) private readonly outbox: Outbox,
    private readonly events: EventBus,
  ) {}

  /**
   * Runs the write in a transaction. The thread version is checked on save; when a concurrent request got there first
   * the whole write is reloaded and applied again, so two replies to one thread both land. After the attempts run out
   * the `COMMENT_THREAD_VERSION_CONFLICT` (409) reaches the client.
   * Call it outside any other transaction: a nested `run` joins the outer one, so a conflict could not be retried.
   */
  async transact<T>(work: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.tx.run(work);
      } catch (error) {
        if (error instanceof CommentThreadVersionConflictException && attempt < MAX_ATTEMPTS)
          continue;
        throw error;
      }
    }
  }

  async loadThread(rawThreadId: string): Promise<CommentThread> {
    const id = CommentThreadId.parse(rawThreadId);
    const thread = id ? await this.threads.findById(id) : null;
    if (!thread) throw new CommentThreadNotFoundException();
    return thread;
  }

  async loadThreadOfComment(rawCommentId: string): Promise<CommentThread> {
    const id = CommentId.parse(rawCommentId);
    const thread = id ? await this.threads.findByCommentId(id) : null;
    if (!thread) throw new CommentNotFoundException();
    return thread;
  }

  /** Drops mentions of users who cannot view the board, then reads the remaining mentions off the body. */
  async sanitize(boardId: string, body: string): Promise<{ body: string; mentionIds: string[] }> {
    const allowed = new Set(await this.boards.viewers(boardId));
    const clean = stripMentions(body, allowed);
    return { body: clean, mentionIds: extractMentions(clean) };
  }

  /**
   * Saves (or, with `remove`, deletes) the thread, enqueues its domain events and publishes the in-process change
   * after commit. Returns the full thread, or null when it was deleted. Call inside `transact`.
   */
  async commit(thread: CommentThread, remove = false): Promise<CommentThreadView | null> {
    if (remove) await this.threads.delete(thread);
    else await this.threads.save(thread);
    const events = thread.pullDomainEvents() as OutboxableDomainEvent[];
    if (events.length > 0) await this.outbox.enqueue(events.map(toIntegrationEvent));
    const view = remove ? null : await this.readModel.get(thread.id);
    this.tx.afterCommit(() => {
      this.events.publish(new CommentThreadChangedEvent(thread.boardId, thread.id, remove));
    });
    return view;
  }
}
