import { randomUUID } from 'node:crypto';

import { type Board, DEFAULT_MAP_APPEARANCE, type Workspace } from '@board/contracts';

import { Topic } from '../src/modules/mindmaps/domain';
import { UserId } from '../src/shared/domain';
import { PrismaTransactionManager } from '../src/shared/infrastructure/prisma/prisma-transaction-manager';
import { PrismaMindMapReadModel } from '../src/modules/mindmaps/infrastructure/prisma-mindmap.read-model';
import {
  PrismaMindMapJournal,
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
  let journal: PrismaMindMapJournal;

  beforeAll(async () => {
    t = await startTestApp();
    const prisma = t.app.get(PrismaService);
    tx = t.app.get(PrismaTransactionManager);
    maps = new PrismaMindMapRepository(tx);
    topics = new PrismaTopicRepository(tx);
    readModel = new PrismaMindMapReadModel(prisma);
    journal = new PrismaMindMapJournal(tx);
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
    expect(snapshot.settings).toEqual({ layout: 'MAP', ...DEFAULT_MAP_APPEARANCE, version: 1 });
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
    const before = (await readModel.snapshot(board.id)).topics[0];
    const first = await tx.run(() => maps.lock(board.id, new Date()));
    const after = (await readModel.snapshot(board.id)).topics[0];
    expect(after).toEqual(before);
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

  it('lock refuses a map whose root topic is missing', async () => {
    const { board } = await newBoard();
    await tx.run(() => maps.lock(board.id, new Date()));
    // A row with the root's id that is not a root (the insert of the root then does nothing).
    await t.sql(
      `UPDATE mind_map_topics SET parent_id = gen_random_uuid() WHERE id = '${board.id}'`,
    );
    await expect(tx.run(() => maps.lock(board.id, new Date()))).rejects.toThrow(/root/);
  });

  it('the same topic id may exist on two boards; each board sees its own row', async () => {
    const first = await newBoard();
    const second = await newBoard();
    const shared = topic(first.board.id, first.board.id, first.ownerId);
    const twin = Topic.create({
      id: shared.id,
      boardId: second.board.id,
      parentId: second.board.id,
      orderKey: 'a0',
      side: null,
      title: 'Twin',
      actorId: second.ownerId,
      now: new Date(),
    });
    await tx.run(async () => {
      await maps.lock(first.board.id, new Date());
      await topics.saveAll([shared]);
    });
    await tx.run(async () => {
      await maps.lock(second.board.id, new Date());
      await topics.saveAll([twin]);
      twin.rename('Twin 2', second.ownerId, new Date());
      await topics.saveAll([twin]);
    });
    const [mine] = await topics.findByIds(first.board.id, [shared.id], { includeDeleted: true });
    const [theirs] = await topics.findByIds(second.board.id, [shared.id], { includeDeleted: true });
    expect(mine?.toSnapshot()).toMatchObject({ boardId: first.board.id, title: 'T', version: 1 });
    expect(theirs?.toSnapshot()).toMatchObject({ boardId: second.board.id, title: 'Twin 2' });
    expect(await topics.ancestorChain(second.board.id, shared.id)).toEqual([
      { id: shared.id, deletedAt: null },
      { id: second.board.id, deletedAt: null },
    ]);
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

  it('snapshot reads NULL markers and labels (rows written without the MM2 columns) as empty', async () => {
    const { board, ownerId } = await newBoard();
    const added = topic(board.id, board.id, ownerId);
    await tx.run(async () => {
      await maps.lock(board.id, new Date());
      await topics.saveAll([added]);
    });
    await t.sql(
      `UPDATE mind_map_topics SET markers = NULL, labels = NULL WHERE board_id = '${board.id}'`,
    );
    expect(
      await t.sql(
        `SELECT markers IS NULL, labels IS NULL FROM mind_map_topics WHERE id = '${added.id}'`,
      ),
    ).toEqual(['t\tt']);
    const snapshot = await readModel.snapshot(board.id);
    expect(snapshot.topics.find((x) => x.id === added.id)).toMatchObject({
      markers: [],
      labels: [],
    });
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
  });

  it('stores floating positions; liveChildrenOrdered sorts by code units and skips deleted children', async () => {
    const { board, ownerId } = await newBoard();
    const lower = topic(board.id, board.id, ownerId, 'a0');
    const upper = topic(board.id, board.id, ownerId, 'B0');
    const gone = topic(board.id, board.id, ownerId, 'A0');
    const floating = topic(board.id, board.id, ownerId, 'c0');
    await tx.run(async () => {
      await maps.lock(board.id, new Date());
      gone.delete(ownerId, new Date());
      floating.detach({ x: -12.5, y: 40 }, 'c0', ownerId, new Date());
      await topics.saveAll([lower, upper, gone, floating]);
    });
    await tx.run(async () => {
      expect((await topics.liveChildrenOrdered(board.id, board.id)).map((x) => x.id)).toEqual([
        upper.id,
        lower.id,
      ]);
      const [stored] = await topics.findByIds(board.id, [floating.id], { includeDeleted: false });
      expect(stored?.toSnapshot()).toMatchObject({
        parentId: null,
        floatingPosition: { x: -12.5, y: 40 },
      });
    });
  });

  it('changes round-trips the journal result', async () => {
    const { board, ownerId } = await newBoard();
    const added = topic(board.id, board.id, ownerId);
    const operationId = randomUUID();
    const operations = [
      {
        type: 'ADD_TOPIC',
        topicId: added.id,
        payload: { parentId: board.id, orderKey: 'a0', side: null, title: 'T' },
      },
    ];
    const snap = added.toSnapshot();
    const result = {
      topics: [
        {
          ...snap,
          createdAt: snap.createdAt.toISOString(),
          updatedAt: snap.updatedAt.toISOString(),
          deletedAt: null,
        },
      ],
      settings: { layout: 'LOGIC_RIGHT' as const, version: 2 },
      resolutions: [{ topicId: added.id, kind: 'REATTACHED' as const, parentId: board.id }],
    };
    await tx.run(async () => {
      const map = await maps.lock(board.id, new Date());
      const revision = map.advanceRevision(new Date());
      await maps.save(map);
      await journal.append({
        operationId,
        boardId: board.id,
        revision,
        baseRevision: 0n,
        actorId: ownerId,
        clientId: 'client-1',
        type: 'ADD_TOPIC',
        payload: operations,
        result,
        createdAt: new Date(),
      });
    });
    const changes = await readModel.changes(board.id, 0n, 10);
    expect(changes.revision).toBe(1n);
    expect(changes.operations).toHaveLength(1);
    expect(changes.operations[0]).toMatchObject({
      operationId,
      revision: '1',
      actorId: ownerId,
      clientId: 'client-1',
      operations,
      topics: result.topics,
      settings: result.settings,
      // Written without the MM3 structure arrays.
      relationships: [],
      boundaries: [],
      summaries: [],
    });
    expect(await readModel.changes(board.id, 1n, 10)).toMatchObject({ operations: [] });
    expect((await journal.find(board.id, operationId))?.result).toEqual(result);
  });
});
