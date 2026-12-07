import type { CanvasElement, CommittedBoardOperation, ElementOperation } from '@board/contracts';

import { CanvasOperationsAppliedEvent } from '../../canvas/application';
import { CommentThread, type CommentThreadRepository } from '../domain';
import type { CommentWriter } from './comment-writer';
import { DetachThreadsOfDeletedElements } from './element-deletions.handler';

const BOARD = '11111111-1111-4111-8111-111111111111';
const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const DELETED = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const RESTORED = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

function thread(id: string, elementId: string, detached = false): CommentThread {
  const t = CommentThread.create({
    id,
    boardId: BOARD,
    elementId,
    x: 10,
    y: 20,
    authorId: USER,
    commentId: `${id.slice(0, -1)}f`,
    body: 'Hi',
    mentionIds: [],
    now: new Date(),
  });
  if (detached) t.detach(1, 2);
  t.pullDomainEvents();
  return t;
}

function element(id: string, deleted: boolean): CanvasElement {
  return {
    id,
    x: 100,
    y: 50,
    deletedAt: deleted ? new Date().toISOString() : null,
  } as CanvasElement;
}

function event(elements: CanvasElement[], operations: Partial<ElementOperation>[] = []) {
  return new CanvasOperationsAppliedEvent(BOARD, {
    revision: '7',
    elements,
    operations,
  } as CommittedBoardOperation);
}

function setup(threads: CommentThread[], failTransact = false) {
  const asked: string[][] = [];
  const committed: CommentThread[] = [];
  const repo = {
    findAttachedTo: (_board: string, ids: readonly string[]) => {
      asked.push([...ids]);
      return Promise.resolve(threads.filter((t) => ids.includes(t.elementId ?? '')));
    },
  } as unknown as CommentThreadRepository;
  const writer = {
    transact: <T>(work: () => Promise<T>) =>
      failTransact ? Promise.reject(new Error('db down')) : work(),
    commit: (t: CommentThread) => {
      committed.push(t);
      return Promise.resolve(null);
    },
  } as unknown as CommentWriter;
  return { handler: new DetachThreadsOfDeletedElements(repo, writer), asked, committed };
}

describe('DetachThreadsOfDeletedElements', () => {
  it('detaches threads of deleted elements at element position + offset, skipping detached ones', async () => {
    const fresh = thread('11111111-0000-4000-8000-000000000001', DELETED);
    const already = thread('11111111-0000-4000-8000-000000000002', DELETED, true);
    const { handler, committed } = setup([fresh, already]);
    await handler.handle(event([element(DELETED, true)]));
    expect(committed).toEqual([fresh]);
    expect([fresh.detachedX, fresh.detachedY]).toEqual([110, 70]);
  });

  it('re-attaches only detached threads of restored elements', async () => {
    const detached = thread('11111111-0000-4000-8000-000000000003', RESTORED, true);
    const attached = thread('11111111-0000-4000-8000-000000000004', RESTORED);
    const { handler, committed } = setup([detached, attached]);
    await handler.handle(
      event([element(RESTORED, false)], [{ type: 'RESTORE_ELEMENT', elementId: RESTORED }]),
    );
    expect(committed).toEqual([detached]);
    expect(detached.detachedX).toBeNull();
  });

  it('does not query for batches without deletions or restores', async () => {
    const { handler, asked } = setup([]);
    await handler.handle(
      event([element(RESTORED, false)], [{ type: 'MOVE_ELEMENT', elementId: RESTORED }]),
    );
    expect(asked).toEqual([]);
  });

  it('never fails the canvas operation', async () => {
    const { handler } = setup([], true);
    await expect(handler.handle(event([element(DELETED, true)]))).resolves.toBeUndefined();
  });
});
