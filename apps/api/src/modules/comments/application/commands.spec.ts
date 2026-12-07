import type { CommentThread as CommentThreadView } from '@board/contracts';
import type { EventBus } from '@nestjs/cqrs';

import type {
  BoardAccessSummary,
  BoardDirectory,
  Clock,
  IntegrationEvent,
  Outbox,
  TransactionManager,
} from '../../../shared/application';
import {
  CommentThread,
  type CommentThreadReadModel,
  type CommentThreadRepository,
  CommentThreadVersionConflictException,
} from '../domain';
import { CommentAccess } from './comment-access';
import { CommentWriter } from './comment-writer';
import {
  AddCommentReplyHandler,
  CreateCommentThreadHandler,
  DeleteCommentHandler,
  UpdateCommentHandler,
} from './commands';
import { CommentThreadChangedEvent } from './events';

const NOW = new Date('2026-01-01T00:00:00Z');
const BOARD = '11111111-1111-4111-8111-111111111111';
const ALICE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BOB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OUTSIDER = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

/** Like a database: every load is a fresh copy, so a failed attempt cannot leak changes into the next one. */
function copy(t: CommentThread): CommentThread {
  return CommentThread.restore(
    {
      id: t.id,
      boardId: t.boardId,
      elementId: t.elementId,
      x: t.x,
      y: t.y,
      detachedX: t.detachedX,
      detachedY: t.detachedY,
      status: t.status,
      createdBy: t.createdBy,
      createdAt: t.createdAt,
      resolvedAt: t.resolvedAt,
      resolvedBy: t.resolvedBy,
      version: t.version,
    },
    t.comments.map((c) => ({ ...c.props })),
  );
}

class FakeRepo implements CommentThreadRepository {
  readonly threads = new Map<string, CommentThread>();
  failSavesWithConflict = 0;
  findById(id: string): Promise<CommentThread | null> {
    const t = this.threads.get(id);
    return Promise.resolve(t ? copy(t) : null);
  }
  findByCommentId(commentId: string): Promise<CommentThread | null> {
    const t = [...this.threads.values()].find((x) => x.comments.some((c) => c.id === commentId));
    return Promise.resolve(t ? copy(t) : null);
  }
  save(thread: CommentThread): Promise<void> {
    if (this.failSavesWithConflict > 0) {
      this.failSavesWithConflict--;
      return Promise.reject(new CommentThreadVersionConflictException(thread.version));
    }
    this.threads.set(thread.id, copy(thread));
    return Promise.resolve();
  }
  delete(thread: CommentThread): Promise<void> {
    this.threads.delete(thread.id);
    return Promise.resolve();
  }
  findAttachedTo(): Promise<CommentThread[]> {
    return Promise.resolve([]);
  }
}

class FakeTx implements TransactionManager {
  private queue: Array<() => void | Promise<void>> = [];
  async run<T>(work: () => Promise<T>): Promise<T> {
    try {
      const result = await work();
      const callbacks = this.queue;
      this.queue = [];
      for (const cb of callbacks) await cb();
      return result;
    } catch (error) {
      this.queue = [];
      throw error;
    }
  }
  afterCommit(callback: () => void | Promise<void>): void {
    this.queue.push(callback);
  }
}

function setup(access: Partial<BoardAccessSummary> = {}) {
  const repo = new FakeRepo();
  const outbox: IntegrationEvent[] = [];
  const published: unknown[] = [];
  const summary: BoardAccessSummary = {
    boardId: BOARD,
    workspaceId: 'w',
    kind: 'WHITEBOARD',
    canView: true,
    canEdit: true,
    canComment: true,
    canManage: false,
    archived: false,
    ...access,
  };
  const boards: BoardDirectory = {
    access: () => Promise.resolve(summary),
    viewers: () => Promise.resolve([ALICE, BOB]),
    describe: () => Promise.resolve({ id: BOARD, name: 'B', workspaceId: 'w' }),
  };
  const readModel: CommentThreadReadModel = {
    listByBoard: () => Promise.resolve([]),
    get: (id) => Promise.resolve({ id } as CommentThreadView),
  };
  const outboxPort: Outbox = {
    enqueue: (events) => {
      outbox.push(...events);
      return Promise.resolve();
    },
  };
  const bus = { publish: (e: unknown) => published.push(e) } as unknown as EventBus;
  const clock: Clock = { now: () => NOW };
  const writer = new CommentWriter(repo, readModel, boards, new FakeTx(), outboxPort, bus);
  const accessService = new CommentAccess(boards);
  return {
    repo,
    outbox,
    published,
    create: new CreateCommentThreadHandler(accessService, writer, clock),
    reply: new AddCommentReplyHandler(accessService, writer, clock),
    remove: new DeleteCommentHandler(accessService, writer, clock),
    update: new UpdateCommentHandler(accessService, writer, clock),
  };
}

const create = (s: ReturnType<typeof setup>, body: string) =>
  s.create.execute({
    userId: ALICE,
    boardId: BOARD,
    input: { x: 1, y: 2, body },
  });

describe('comment commands', () => {
  it('strips mentions of users who cannot view the board and stores no Mention for them', async () => {
    const s = setup();
    await create(s, `hi <@${BOB}> and <@${OUTSIDER}>`);
    const [thread] = [...s.repo.threads.values()];
    expect(thread?.comments[0]?.body).toBe(`hi <@${BOB}> and`);
    expect(thread?.comments[0]?.mentionIds).toEqual([BOB]);
    const added = s.outbox.find((e) => e.type === 'comments.comment-added');
    expect(added?.payload.mentionedUserIds).toEqual([BOB]);
  });

  it('strips mentions of non-viewers on reply', async () => {
    const s = setup();
    await create(s, 'first');
    const [thread] = [...s.repo.threads.values()];
    await s.reply.execute({
      userId: ALICE,
      threadId: thread?.id ?? '',
      body: `ping <@${OUTSIDER}> <@${BOB}>`,
    });
    const reply = s.repo.threads.get(thread?.id ?? '')?.comments[1];
    expect(reply?.body).toBe(`ping  <@${BOB}>`);
    expect(reply?.mentionIds).toEqual([BOB]);
  });

  it('strips mentions of non-viewers on edit and drops mentions removed by the edit', async () => {
    const s = setup();
    await create(s, `hi <@${BOB}>`);
    const [thread] = [...s.repo.threads.values()];
    const commentId = thread?.comments[0]?.id ?? '';
    await s.update.execute({
      userId: ALICE,
      commentId,
      body: `edited <@${OUTSIDER}>`,
    });
    const edited = s.repo.threads.get(thread?.id ?? '')?.comments[0];
    expect(edited?.body).toBe('edited');
    expect(edited?.mentionIds).toEqual([]);
    const event = s.outbox.find((e) => e.type === 'comments.comment-edited');
    expect(event?.payload.newlyMentioned).toEqual([]);
  });

  it('enqueues events and publishes the in-process change after commit', async () => {
    const s = setup();
    await create(s, 'hello');
    expect(s.outbox.map((e) => e.type)).toEqual([
      'comments.comment-thread-created',
      'comments.comment-added',
    ]);
    const [thread] = [...s.repo.threads.values()];
    expect(s.published).toEqual([new CommentThreadChangedEvent(BOARD, thread?.id ?? '', false)]);
  });

  it('retries a reply when the thread changed in between, so no reply is lost', async () => {
    const s = setup();
    await create(s, 'first');
    const [thread] = [...s.repo.threads.values()];
    s.repo.failSavesWithConflict = 2;
    await s.reply.execute({ userId: BOB, threadId: thread?.id ?? '', body: 'second' });
    expect(s.repo.threads.get(thread?.id ?? '')?.comments).toHaveLength(2);
  });

  it('gives up with the version conflict after repeated conflicts', async () => {
    const s = setup();
    await create(s, 'first');
    const [thread] = [...s.repo.threads.values()];
    s.repo.failSavesWithConflict = 10;
    await expect(
      s.reply.execute({ userId: BOB, threadId: thread?.id ?? '', body: 'x' }),
    ).rejects.toBeInstanceOf(CommentThreadVersionConflictException);
  });

  it('deleting the only comment deletes the thread, returns null and publishes deleted', async () => {
    const s = setup();
    await create(s, 'only');
    const [thread] = [...s.repo.threads.values()];
    const result = await s.remove.execute({
      userId: ALICE,
      commentId: thread?.comments[0]?.id ?? '',
    });
    expect(result).toBeNull();
    expect(s.repo.threads.size).toBe(0);
    expect(s.published.at(-1)).toEqual(
      new CommentThreadChangedEvent(BOARD, thread?.id ?? '', true),
    );
  });

  it('answers a malformed thread id with not found', async () => {
    const s = setup();
    await expect(
      s.reply.execute({ userId: ALICE, threadId: 'nope', body: 'x' }),
    ).rejects.toMatchObject({ reason: 'COMMENT_THREAD_NOT_FOUND' });
  });
});
