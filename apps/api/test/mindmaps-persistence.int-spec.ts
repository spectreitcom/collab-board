import { randomUUID } from 'node:crypto';

import type { Board, Workspace } from '@board/contracts';

import { Topic } from '../src/modules/mindmaps/domain';
import { UserId } from '../src/shared/domain';
import { PrismaTransactionManager } from '../src/shared/infrastructure/prisma/prisma-transaction-manager';
import { PrismaMindMapReadModel } from '../src/modules/mindmaps/infrastructure/prisma-mindmap.read-model';
import {
  PrismaMindMapRepository,
  PrismaTopicRepository,
} from '../src/modules/mindmaps/infrastructure/prisma-mindmap.repositories';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service';
import { bodyOf, signUp } from './support/http';
import { startTestApp, type TestApp } from './support/test-app';

describe('Mind map persistence (PostgreSQL)', () => {
  let t: TestApp;
  let tx: PrismaTransactionManager;
  let maps: PrismaMindMapRepository;
  let topics: PrismaTopicRepository;
  let readModel: PrismaMindMapReadModel;

  beforeAll(async () => {
    t = await startTestApp();
    const prisma = t.app.get(PrismaService);
    tx = t.app.get(PrismaTransactionManager);
    maps = new PrismaMindMapRepository(tx);
    topics = new PrismaTopicRepository(tx);
    readModel = new PrismaMindMapReadModel(prisma);
  });

  afterAll(async () => {
    await t?.stop();
  });

  async function newBoard() {
    const owner = await signUp(t.app, 'owner');
    const workspace = bodyOf<Workspace>(
      await owner.post('/workspaces', { name: 'MM' }).expect(201),
    );
    const board = bodyOf<Board>(
      await owner
        .post(`/workspaces/${workspace.id}/boards`, { name: 'Map', visibility: 'PRIVATE' })
        .expect(201),
    );
    return { board, ownerId: owner.id as UserId };
  }

  const topic = (boardId: string, parentId: string, actor: UserId, orderKey = 'a0') =>
    Topic.create({
      id: randomUUID(),
      boardId,
      parentId,
      orderKey,
      side: null,
      title: 'T',
      actorId: actor,
      now: new Date(),
    });

  it('snapshot of a board without a map row returns the virtual root', async () => {
    const { board, ownerId } = await newBoard();
    const snapshot = await readModel.snapshot(board.id);
    expect(snapshot.revision).toBe(0n);
    expect(snapshot.settings).toEqual({ layout: 'MAP', version: 1 });
    expect(snapshot.topics).toHaveLength(1);
    expect(snapshot.topics[0]).toMatchObject({
      id: board.id,
      boardId: board.id,
      parentId: null,
      orderKey: 'a0',
      side: null,
      title: 'Central Topic',
      version: 1,
      createdBy: ownerId,
      updatedBy: ownerId,
      deletedAt: null,
    });
  });

  it('lock requires a transaction', async () => {
    const { board } = await newBoard();
    await expect(maps.lock(board.id, new Date())).rejects.toThrow(/transaction/);
  });

  it('lock lazily creates the map row and the root topic, idempotently', async () => {
    const { board, ownerId } = await newBoard();
    const first = await tx.run(() => maps.lock(board.id, new Date()));
    expect(first.revision).toBe(0n);
    expect(first.layout).toBe('MAP');
    await tx.run(() => maps.lock(board.id, new Date()));
    expect(await t.sql(`SELECT count(*) FROM mind_maps WHERE board_id = '${board.id}'`)).toEqual([
      '1',
    ]);
    expect(
      await t.sql(
        `SELECT id, parent_id IS NULL, title, order_key, created_by FROM mind_map_topics WHERE board_id = '${board.id}'`,
      ),
    ).toEqual([`${board.id}\tt\tCentral Topic\ta0\t${ownerId}`]);
  });

  it('saves revisions and reads the live snapshot', async () => {
    const { board, ownerId } = await newBoard();
    await tx.run(async () => {
      const map = await maps.lock(board.id, new Date());
      map.advanceRevision(new Date());
      await maps.save(map);
      await topics.saveAll([topic(board.id, board.id, ownerId)]);
    });
    const snapshot = await readModel.snapshot(board.id);
    expect(snapshot.revision).toBe(1n);
    expect(snapshot.topics.map((x) => x.id)).toContain(board.id);
    expect(snapshot.topics).toHaveLength(2);
  });

  it('ancestorChain walks up to the root, deleted topics included', async () => {
    const { board, ownerId } = await newBoard();
    const a = topic(board.id, board.id, ownerId);
    const b = topic(board.id, a.id, ownerId);
    const c = topic(board.id, b.id, ownerId);
    b.delete(ownerId, new Date());
    await tx.run(async () => {
      await maps.lock(board.id, new Date());
      await topics.saveAll([a, b, c]);
    });
    const chain = await topics.ancestorChain(board.id, c.id);
    expect(chain.map((entry) => entry.id)).toEqual([c.id, b.id, a.id, board.id]);
    expect(chain.map((entry) => entry.deletedAt !== null)).toEqual([false, true, false, false]);
    expect(await topics.liveDescendantIds(board.id, board.id)).toEqual([a.id]);
    expect(await topics.countLive(board.id)).toBe(3);
    expect(await topics.existsElsewhere(a.id, board.id)).toBe(false);
    expect(await topics.existsElsewhere(a.id, randomUUID())).toBe(true);
  });
});
