import { type CommentThread, ServerEvent } from '@board/contracts';
import type { QueryBus } from '@nestjs/cqrs';

import { CommentThreadChangedEvent } from '../../comments/application';
import { BroadcastCommentThreadChanges } from './event-handlers';
import type { RealtimeRooms } from './ports';

const BOARD = '11111111-1111-4111-8111-111111111111';
const THREAD = '22222222-2222-4222-8222-222222222222';

function setup(result: CommentThread | null | Error) {
  const emitted: Array<[string, string, unknown]> = [];
  const executed: unknown[] = [];
  const rooms = {
    emitToBoard: (boardId: string, event: string, payload: unknown) =>
      emitted.push([boardId, event, payload]),
  } as unknown as RealtimeRooms;
  const queries = {
    execute: (query: unknown) => {
      executed.push(query);
      return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
    },
  } as unknown as QueryBus;
  return { handler: new BroadcastCommentThreadChanges(rooms, queries), emitted, executed };
}

describe('BroadcastCommentThreadChanges', () => {
  it('broadcasts the full thread on change', async () => {
    const thread = { id: THREAD, boardId: BOARD } as CommentThread;
    const { handler, emitted } = setup(thread);
    await handler.handle(new CommentThreadChangedEvent(BOARD, THREAD, false));
    expect(emitted).toEqual([[BOARD, ServerEvent.commentThreadUpserted, { thread }]]);
  });

  it('broadcasts a deletion without reading the thread', async () => {
    const { handler, emitted, executed } = setup(null);
    await handler.handle(new CommentThreadChangedEvent(BOARD, THREAD, true));
    expect(executed).toEqual([]);
    expect(emitted).toEqual([
      [BOARD, ServerEvent.commentThreadDeleted, { boardId: BOARD, threadId: THREAD }],
    ]);
  });

  it('announces a thread that vanished before it was read as deleted', async () => {
    const { handler, emitted } = setup(null);
    await handler.handle(new CommentThreadChangedEvent(BOARD, THREAD, false));
    expect(emitted).toEqual([
      [BOARD, ServerEvent.commentThreadDeleted, { boardId: BOARD, threadId: THREAD }],
    ]);
  });

  it('logs read failures instead of throwing', async () => {
    const { handler, emitted } = setup(new Error('db down'));
    await expect(
      handler.handle(new CommentThreadChangedEvent(BOARD, THREAD, false)),
    ).resolves.toBeUndefined();
    expect(emitted).toEqual([]);
  });
});
