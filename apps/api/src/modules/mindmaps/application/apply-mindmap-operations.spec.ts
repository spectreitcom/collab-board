import {
  DEFAULT_MAP_APPEARANCE,
  MAX_OPERATIONS_PAGE,
  type MindMapOperation,
  type MindMapOperationResult,
} from '@board/contracts';
import type { EventBus } from '@nestjs/cqrs';

import type {
  AssetDirectory,
  BoardAccessSummary,
  BoardDirectory,
  TransactionManager,
} from '../../../shared/application';
import { UserId } from '../../../shared/domain';
import {
  type AncestorChain,
  MindMap,
  type MindMapContent,
  type MindMapJournal,
  type MindMapJournalEntry,
  type MindMapProps,
  type MindMapRepository,
  MindMapEditDeniedException,
  Relationship,
  RelationshipLimitExceededException,
  type RelationshipProps,
  type RelationshipRepository,
  RootTopicImmutableException,
  Topic,
  TopicAssetNotUsableException,
  TopicLimitExceededException,
  type TopicProps,
  TopicRange,
  type TopicRangeProps,
  type TopicRangeRepository,
  type TopicRepository,
  compareSiblings,
} from '../domain';
import {
  ApplyMindMapOperationsCommand,
  ApplyMindMapOperationsHandler,
} from './apply-mindmap-operations';
import { MindMapOperationsAppliedEvent } from './events';
import { MindMapAccess } from './mindmap-access';
import {
  GetMindMapViewStateHandler,
  GetMindMapViewStateQuery,
  SaveMindMapViewStateCommand,
  SaveMindMapViewStateHandler,
} from './view-state';
import { MindMapConflictException } from './views';
import type { MindMapReadModel, MindMapViewStateStore } from './ports';
import { GetMindMapChangesHandler, GetMindMapChangesQuery } from './queries';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const WHITEBOARD = '2b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const OTHER_BOARD = '1b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const alice = UserId.generate();
const bob = UserId.generate();
const NOW = new Date('2026-12-02T10:00:00Z');

const id = (): string => crypto.randomUUID();

class InMemoryTopics implements TopicRepository {
  readonly rows = new Map<string, TopicProps>();

  seed(props: Partial<TopicProps> & { id: string; parentId: string | null }): TopicProps {
    const row: TopicProps = {
      boardId: BOARD,
      orderKey: 'a0',
      side: null,
      title: 'Topic',
      note: '',
      markers: [],
      labels: [],
      hyperlink: null,
      image: null,
      style: {},
      summaryId: null,
      floatingPosition: null,
      version: 1,
      createdBy: alice,
      updatedBy: alice,
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: null,
      ...props,
    };
    this.rows.set(row.id, row);
    return row;
  }
  findByIds(
    boardId: string,
    ids: readonly string[],
    opts: { includeDeleted: boolean },
  ): Promise<Topic[]> {
    return Promise.resolve(
      ids
        .map((i) => this.rows.get(i))
        .filter((r): r is TopicProps => r?.boardId === boardId)
        .filter((r) => opts.includeDeleted || r.deletedAt === null)
        .map((r) => Topic.restore(r)),
    );
  }
  ancestorChain(boardId: string, topicId: string): Promise<AncestorChain> {
    const chain: { id: string; deletedAt: Date | null }[] = [];
    let row = this.rows.get(topicId);
    while (row && row.boardId === boardId) {
      chain.push({ id: row.id, deletedAt: row.deletedAt });
      row = row.parentId ? this.rows.get(row.parentId) : undefined;
    }
    return Promise.resolve(chain);
  }
  liveDescendantIds(boardId: string, topicId: string): Promise<string[]> {
    const out: string[] = [];
    let frontier = [topicId];
    while (frontier.length > 0) {
      const set = new Set(frontier);
      frontier = [...this.rows.values()]
        .filter((r) => r.boardId === boardId && r.deletedAt === null && set.has(r.parentId ?? ''))
        .map((r) => r.id);
      out.push(...frontier);
    }
    return Promise.resolve(out);
  }
  liveChildrenOrdered(boardId: string, parentId: string): Promise<Topic[]> {
    return Promise.resolve(
      [...this.rows.values()]
        .filter((r) => r.boardId === boardId && r.deletedAt === null && r.parentId === parentId)
        .sort(compareSiblings)
        .map((r) => Topic.restore(r)),
    );
  }
  countLive(boardId: string): Promise<number> {
    let count = 0;
    for (const r of this.rows.values()) if (r.boardId === boardId && r.deletedAt === null) count++;
    return Promise.resolve(count);
  }
  liveReferencesImage(boardId: string, assetId: string): Promise<boolean> {
    return Promise.resolve(
      [...this.rows.values()].some(
        (r) => r.boardId === boardId && r.deletedAt === null && r.image?.assetId === assetId,
      ),
    );
  }
  saveAll(topics: readonly Topic[]): Promise<void> {
    for (const t of topics) this.rows.set(t.id, t.toSnapshot());
    return Promise.resolve();
  }
}

class InMemoryRelationships implements RelationshipRepository {
  readonly rows = new Map<string, RelationshipProps>();
  seed(props: Pick<RelationshipProps, 'id' | 'fromTopicId' | 'toTopicId'>): RelationshipProps {
    const row: RelationshipProps = {
      boardId: BOARD,
      label: '',
      controls: [
        { dx: 0, dy: 0 },
        { dx: 0, dy: 0 },
      ],
      startArrow: 'NONE',
      endArrow: 'ARROW',
      version: 1,
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: null,
      ...props,
    };
    this.rows.set(row.id, row);
    return row;
  }
  findByIds(boardId: string, ids: readonly string[]): Promise<Relationship[]> {
    return Promise.resolve(
      ids
        .map((i) => this.rows.get(i))
        .filter((r): r is RelationshipProps => r?.boardId === boardId)
        .map((r) => Relationship.restore(r)),
    );
  }
  findLiveTouching(boardId: string, topicIds: readonly string[]): Promise<Relationship[]> {
    const ids = new Set(topicIds);
    return Promise.resolve(
      [...this.rows.values()]
        .filter((r) => r.boardId === boardId && r.deletedAt === null)
        .filter((r) => ids.has(r.fromTopicId) || ids.has(r.toTopicId))
        .map((r) => Relationship.restore(r)),
    );
  }
  countLive(boardId: string): Promise<number> {
    return Promise.resolve(
      [...this.rows.values()].filter((r) => r.boardId === boardId && r.deletedAt === null).length,
    );
  }
  saveAll(relationships: readonly Relationship[]): Promise<void> {
    for (const r of relationships) this.rows.set(r.id, r.toSnapshot());
    return Promise.resolve();
  }
}

class InMemoryRanges implements TopicRangeRepository {
  readonly rows = new Map<string, TopicRangeProps>();
  findByIds(boardId: string, ids: readonly string[]): Promise<TopicRange[]> {
    return Promise.resolve(
      ids
        .map((i) => this.rows.get(i))
        .filter((r): r is TopicRangeProps => r?.boardId === boardId)
        .map((r) => TopicRange.restore(r)),
    );
  }
  findLiveByParents(boardId: string, parentTopicIds: readonly string[]): Promise<TopicRange[]> {
    const ids = new Set(parentTopicIds);
    return Promise.resolve(
      [...this.rows.values()]
        .filter((r) => r.boardId === boardId && r.deletedAt === null && ids.has(r.parentTopicId))
        .map((r) => TopicRange.restore(r)),
    );
  }
  saveAll(ranges: readonly TopicRange[]): Promise<void> {
    for (const r of ranges) this.rows.set(r.id, r.toSnapshot());
    return Promise.resolve();
  }
}

class InMemoryMaps implements MindMapRepository {
  props: MindMapProps = MindMap.initial(BOARD, NOW).toSnapshot();
  lock(): Promise<MindMap> {
    return Promise.resolve(MindMap.restore(this.props));
  }
  save(map: MindMap): Promise<void> {
    this.props = map.toSnapshot();
    return Promise.resolve();
  }
  liveContent(): Promise<MindMapContent> {
    throw new Error('not used by batches');
  }
  copyMap(): Promise<void> {
    throw new Error('not used by batches');
  }
}

class InMemoryJournal implements MindMapJournal {
  readonly entries: MindMapJournalEntry[] = [];
  find(boardId: string, operationId: string): Promise<MindMapJournalEntry | null> {
    return Promise.resolve(
      this.entries.find((e) => e.boardId === boardId && e.operationId === operationId) ?? null,
    );
  }
  append(entry: MindMapJournalEntry): Promise<void> {
    this.entries.push(entry);
    return Promise.resolve();
  }
}

class InMemoryViewStates implements MindMapViewStateStore {
  readonly rows = new Map<string, string[]>();
  get(boardId: string, userId: string): Promise<string[]> {
    return Promise.resolve(this.rows.get(`${boardId}:${userId}`) ?? []);
  }
  put(boardId: string, userId: string, collapsed: string[]): Promise<void> {
    this.rows.set(`${boardId}:${userId}`, collapsed);
    return Promise.resolve();
  }
}

const READY_ASSET = '3b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const FOREIGN_ASSET = '4b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const assetDirectory: AssetDirectory = {
  find: (assetId) =>
    Promise.resolve(
      assetId === READY_ASSET
        ? { boardId: BOARD, status: 'READY' }
        : assetId === FOREIGN_ASSET
          ? { boardId: OTHER_BOARD, status: 'READY' }
          : null,
    ),
};

function setup(canEdit = true) {
  const topics = new InMemoryTopics();
  topics.seed({ id: BOARD, parentId: null, title: 'Central Topic' });
  const maps = new InMemoryMaps();
  const relationships = new InMemoryRelationships();
  const ranges = new InMemoryRanges();
  const journal = new InMemoryJournal();
  const directory: BoardDirectory = {
    access: (boardId): Promise<BoardAccessSummary | null> => {
      if (boardId !== BOARD && boardId !== WHITEBOARD) return Promise.resolve(null);
      return Promise.resolve({
        boardId,
        workspaceId: 'ws',
        kind: boardId === BOARD ? 'MIND_MAP' : 'WHITEBOARD',
        canView: true,
        canEdit,
        canComment: canEdit,
        canManage: false,
        archived: false,
      });
    },
    viewers: () => Promise.resolve([]),
    describe: () => Promise.resolve(null),
  };
  const tx: TransactionManager = {
    run: (work) => work(),
    afterCommit: (callback) => void callback(),
  };
  const published: unknown[] = [];
  const access = new MindMapAccess(directory);
  const clock = { now: () => NOW };
  const handler = new ApplyMindMapOperationsHandler(
    access,
    tx,
    maps,
    topics,
    relationships,
    ranges,
    journal,
    assetDirectory,
    clock,
    {
      publish: (event: unknown) => published.push(event),
    } as unknown as EventBus,
  );
  const apply = (
    actor: UserId,
    operations: MindMapOperation[],
    operationId = id(),
    boardId = BOARD,
    batchBoardId = boardId,
  ): Promise<MindMapOperationResult> =>
    handler.execute(
      new ApplyMindMapOperationsCommand(actor, boardId, {
        operationId,
        boardId: batchBoardId,
        clientId: 'client-1',
        baseRevision: '0',
        operations,
      }),
    );
  const viewStates = new InMemoryViewStates();
  const saveView = new SaveMindMapViewStateHandler(access, topics, viewStates, clock);
  const getView = new GetMindMapViewStateHandler(access, viewStates);
  return {
    topics,
    relationships,
    ranges,
    maps,
    journal,
    published,
    apply,
    saveView,
    getView,
  };
}

const add = (
  topicId: string,
  parentId: string | null,
  title = 'New',
  side: 'LEFT' | 'RIGHT' | null = null,
): MindMapOperation => ({
  type: 'ADD_TOPIC',
  topicId,
  payload: { parentId, orderKey: 'a1', side, title },
});
const rename = (topicId: string, expectedVersion: number, title: string): MindMapOperation => ({
  type: 'UPDATE_TOPIC',
  topicId,
  expectedVersion,
  payload: { changes: { title } },
});
const move = (topicId: string, expectedVersion: number, parentId: string): MindMapOperation => ({
  type: 'MOVE_TOPIC',
  topicId,
  expectedVersion,
  payload: { parentId, orderKey: 'b0', side: null, floatingPosition: null },
});
const del = (topicId: string, expectedVersion: number): MindMapOperation => ({
  type: 'DELETE_TOPIC',
  topicId,
  expectedVersion,
  payload: {},
});
const restore = (topicId: string, expectedVersion: number): MindMapOperation => ({
  type: 'RESTORE_TOPIC',
  topicId,
  expectedVersion,
  payload: {},
});

describe('ApplyMindMapOperationsHandler', () => {
  it('adds child and sibling in one batch (second ADD parent is the first ADD)', async () => {
    const { apply, topics, maps, journal, published } = setup();
    const a = id();
    const b = id();
    const result = await apply(alice, [add(a, BOARD, 'A', 'LEFT'), add(b, a, 'B', 'LEFT')]);

    expect(result).toMatchObject({ revision: '1', duplicate: false, resolutions: [] });
    expect(result.topics.map((t) => t.id)).toEqual([a, b]);
    expect(topics.rows.get(a)).toMatchObject({ parentId: BOARD, side: 'LEFT', version: 1 });
    // Only children of the root carry a side.
    expect(topics.rows.get(b)).toMatchObject({ parentId: a, side: null });
    expect(maps.props.revision).toBe(1n);
    expect(journal.entries[0]).toMatchObject({ revision: 1n, type: 'ADD_TOPIC', actorId: alice });
    expect(journal.entries[0]!.result.topics[0]).toMatchObject({
      id: a,
      createdAt: NOW.toISOString(),
    });
    expect(published).toHaveLength(1);
    expect(published[0]).toBeInstanceOf(MindMapOperationsAppliedEvent);
  });

  it('re-attaches ADD under nearest live ancestor when parent was deleted', async () => {
    const { apply, topics } = setup();
    const a = id();
    topics.seed({ id: a, parentId: BOARD, deletedAt: NOW, version: 2 });
    const c = id();
    const result = await apply(alice, [add(c, a)]);
    expect(result.resolutions[0]).toEqual({ topicId: c, kind: 'REATTACHED', parentId: BOARD });
    expect(topics.rows.get(c)).toMatchObject({ parentId: BOARD, orderKey: 'a1', side: 'RIGHT' });
  });

  it('rejects ADD whose parent is not on this map', async () => {
    const { apply, topics } = setup();
    const foreign = id();
    topics.seed({ id: foreign, parentId: null, boardId: OTHER_BOARD });
    await expect(apply(alice, [add(id(), foreign)])).rejects.toMatchObject({
      reason: 'TOPIC_NOT_FOUND',
    });
    await expect(apply(alice, [add(id(), id())])).rejects.toMatchObject({
      reason: 'TOPIC_NOT_FOUND',
    });
  });

  it('rejects topic ids that already exist on this map, deleted ones included', async () => {
    const { apply, topics } = setup();
    const deleted = id();
    topics.seed({ id: deleted, parentId: BOARD, deletedAt: NOW });
    await expect(apply(alice, [add(deleted, BOARD)])).rejects.toMatchObject({
      reason: 'TOPIC_EXISTS',
    });
    await expect(apply(alice, [add(BOARD, BOARD)])).rejects.toMatchObject({
      reason: 'TOPIC_EXISTS',
    });
  });

  it('accepts a topic id that is used on another board (ids are unique per board)', async () => {
    const { apply, topics } = setup();
    const foreign = id();
    topics.seed({ id: foreign, parentId: null, boardId: OTHER_BOARD });
    const result = await apply(alice, [add(foreign, BOARD)]);
    expect(result.topics).toEqual([expect.objectContaining({ id: foreign, boardId: BOARD })]);
  });

  it('rejects only the cycling MOVE', async () => {
    const { apply, topics } = setup();
    const a = id();
    const c = id();
    topics.seed({ id: a, parentId: BOARD });
    topics.seed({ id: c, parentId: a });
    const result = await apply(alice, [move(a, 1, c), rename(c, 1, 'Renamed')]);

    expect(result.resolutions).toEqual([{ topicId: a, kind: 'MOVE_REJECTED', parentId: BOARD }]);
    expect(topics.rows.get(a)).toMatchObject({ parentId: BOARD, version: 1 });
    expect(topics.rows.get(c)).toMatchObject({ title: 'Renamed', version: 2 });
    expect(result.topics.map((t) => t.id)).toEqual([c]);
  });

  it('moves a topic and assigns a side under the root', async () => {
    const { apply, topics } = setup();
    const a = id();
    const b = id();
    topics.seed({ id: a, parentId: BOARD, side: 'LEFT' });
    topics.seed({ id: b, parentId: a });
    await apply(alice, [move(b, 1, BOARD)]);
    expect(topics.rows.get(b)).toMatchObject({ parentId: BOARD, side: 'RIGHT', version: 2 });
  });

  it('two batches adding children under the same parent both succeed', async () => {
    const { apply, topics } = setup();
    const a = id();
    topics.seed({ id: a, parentId: BOARD });
    await apply(alice, [add(id(), a)]);
    const second = await apply(bob, [add(id(), a)]);
    expect(second.revision).toBe('2');
    expect(topics.rows.get(a)?.version).toBe(1);
  });

  it('UPDATE_TOPIC content: applies, ignores an unchanged update and checks new images', async () => {
    const { apply, topics } = setup();
    const a = id();
    topics.seed({ id: a, parentId: BOARD });
    const update = (
      expectedVersion: number,
      changes: Extract<MindMapOperation, { type: 'UPDATE_TOPIC' }>['payload']['changes'],
    ): MindMapOperation => ({
      type: 'UPDATE_TOPIC',
      topicId: a,
      expectedVersion,
      payload: { changes },
    });

    const first = await apply(alice, [update(1, { note: 'n', labels: ['x'] })]);
    expect(first.topics[0]).toMatchObject({ note: 'n', labels: ['x'], version: 2 });
    const same = await apply(alice, [update(2, { note: 'n', labels: ['x'] })]);
    expect(same.topics).toEqual([]);
    expect(topics.rows.get(a)!.version).toBe(2);

    await expect(
      apply(alice, [update(2, { image: { assetId: FOREIGN_ASSET, width: 100 } })]),
    ).rejects.toBeInstanceOf(TopicAssetNotUsableException);
    await expect(
      apply(alice, [update(2, { image: { assetId: id(), width: 100 } })]),
    ).rejects.toBeInstanceOf(TopicAssetNotUsableException);
    const withImage = await apply(alice, [
      update(2, { image: { assetId: READY_ASSET, width: 100 } }),
    ]);
    expect(withImage.topics[0]!.image).toEqual({ assetId: READY_ASSET, width: 100 });
  });

  it('UPDATE_TOPIC accepts an image asset a live topic of the same map already references (P9)', async () => {
    const { apply, topics } = setup();
    // A duplicated map: its topics keep the source board's asset references.
    const source = id();
    topics.seed({ id: source, parentId: BOARD, image: { assetId: FOREIGN_ASSET, width: 80 } });
    const copy = id();
    const result = await apply(alice, [add(copy, BOARD)]);
    expect(result.topics.map((t) => t.id)).toContain(copy);
    const withImage = await apply(alice, [
      {
        type: 'UPDATE_TOPIC',
        topicId: copy,
        expectedVersion: 1,
        payload: { changes: { image: { assetId: FOREIGN_ASSET, width: 80 } } },
      },
    ]);
    expect(withImage.topics[0]!.image).toEqual({ assetId: FOREIGN_ASSET, width: 80 });

    // A deleted topic's reference, or one on another map, grants nothing.
    const other = id();
    topics.seed({
      id: id(),
      parentId: BOARD,
      deletedAt: NOW,
      image: { assetId: other, width: 80 },
    });
    topics.seed({
      id: id(),
      boardId: OTHER_BOARD,
      parentId: null,
      image: { assetId: other, width: 80 },
    });
    await expect(
      apply(alice, [
        {
          type: 'UPDATE_TOPIC',
          topicId: copy,
          expectedVersion: 2,
          payload: { changes: { image: { assetId: other, width: 80 } } },
        },
      ]),
    ).rejects.toBeInstanceOf(TopicAssetNotUsableException);
  });

  it('stale UPDATE_TOPIC rejects the batch with conflict carrying current topic', async () => {
    const { apply, topics, maps, journal, published } = setup();
    const a = id();
    topics.seed({ id: a, parentId: BOARD, title: 'Server', version: 3 });
    const fresh = id();
    const error = await apply(alice, [add(fresh, BOARD), rename(a, 2, 'Mine')]).catch(
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(MindMapConflictException);
    const { conflicts } = error as MindMapConflictException;
    expect(conflicts).toMatchObject([
      { target: 'TOPIC', id: a, current: { title: 'Server', version: 3 } },
    ]);
    expect(topics.rows.has(fresh)).toBe(false);
    expect(maps.props.revision).toBe(0n);
    expect(journal.entries).toHaveLength(0);
    expect(published).toHaveLength(0);
  });

  it('reports a missing topic as a conflict with null state', async () => {
    const { apply } = setup();
    const missing = id();
    const error = await apply(alice, [rename(missing, 1, 'x')]).catch((e: unknown) => e);
    expect((error as MindMapConflictException).conflicts).toEqual([
      { target: 'TOPIC', id: missing, current: null },
    ]);
  });

  it('treats editing a deleted topic as a conflict carrying its deleted state', async () => {
    const { apply, topics } = setup();
    const a = id();
    topics.seed({ id: a, parentId: BOARD, deletedAt: NOW, version: 2 });
    const error = await apply(alice, [rename(a, 2, 'x')]).catch((e: unknown) => e);
    expect((error as MindMapConflictException).conflicts).toMatchObject([
      { target: 'TOPIC', id: a, current: { deletedAt: NOW.toISOString() } },
    ]);
  });

  it('stale UPDATE_MAP is a MAP conflict; a current one changes the layout', async () => {
    const { apply, maps } = setup();
    const change = (expectedVersion: number): MindMapOperation => ({
      type: 'UPDATE_MAP',
      expectedVersion,
      payload: { changes: { layout: 'ORG_DOWN' } },
    });
    const error = await apply(alice, [change(5)]).catch((e: unknown) => e);
    expect((error as MindMapConflictException).conflicts).toEqual([
      {
        target: 'MAP',
        id: BOARD,
        current: { layout: 'MAP', ...DEFAULT_MAP_APPEARANCE, version: 1 },
      },
    ]);
    const result = await apply(alice, [change(1)]);
    expect(result.settings).toEqual({ layout: 'ORG_DOWN', ...DEFAULT_MAP_APPEARANCE, version: 2 });
    expect(maps.props).toMatchObject({ layout: 'ORG_DOWN', version: 2, revision: 1n });
  });

  it('DELETE_TOPIC soft-deletes the subtree; RESTORE_TOPIC of a child whose parent is deleted re-attaches it', async () => {
    const { apply, topics } = setup();
    const a = id();
    const b = id();
    const c = id();
    topics.seed({ id: a, parentId: BOARD });
    topics.seed({ id: b, parentId: a });
    topics.seed({ id: c, parentId: b });
    const deleted = await apply(alice, [del(a, 1)]);

    expect(deleted.topics.map((t) => t.id).sort()).toEqual([a, b, c].sort());
    for (const t of [a, b, c]) expect(topics.rows.get(t)?.deletedAt).toEqual(NOW);

    const restored = await apply(alice, [restore(b, 2)]);
    expect(restored.resolutions).toEqual([{ topicId: b, kind: 'REATTACHED', parentId: BOARD }]);
    expect(topics.rows.get(b)).toMatchObject({ deletedAt: null, parentId: BOARD, side: 'RIGHT' });
    expect(topics.rows.get(a)?.deletedAt).toEqual(NOW);
  });

  it('DELETE_TOPIC also deletes topics added or moved under it earlier in the batch', async () => {
    const { apply, topics } = setup();
    const a = id();
    const x = id();
    const xChild = id();
    topics.seed({ id: a, parentId: BOARD });
    topics.seed({ id: x, parentId: BOARD });
    topics.seed({ id: xChild, parentId: x });
    const fresh = id();
    await apply(alice, [add(fresh, a), move(x, 1, a), del(a, 1)]);
    for (const t of [a, fresh, x, xChild]) expect(topics.rows.get(t)?.deletedAt).toEqual(NOW);
  });

  it('restoring a live topic is a rule violation', async () => {
    const { apply, topics } = setup();
    const a = id();
    topics.seed({ id: a, parentId: BOARD });
    await expect(apply(alice, [restore(a, 1)])).rejects.toMatchObject({
      reason: 'TOPIC_NOT_DELETED',
    });
  });

  it('root cannot be deleted or moved', async () => {
    const { apply, topics } = setup();
    const a = id();
    topics.seed({ id: a, parentId: BOARD });
    await expect(apply(alice, [del(BOARD, 1)])).rejects.toThrow(RootTopicImmutableException);
    await expect(apply(alice, [move(BOARD, 1, a)])).rejects.toThrow(RootTopicImmutableException);
  });

  it('duplicate operationId returns stored result with duplicate: true', async () => {
    const { apply, journal, published } = setup();
    const operationId = id();
    const a = id();
    const first = await apply(alice, [add(a, BOARD)], operationId);
    const second = await apply(alice, [add(a, BOARD)], operationId);
    expect(second).toEqual({ ...first, duplicate: true });
    expect(journal.entries).toHaveLength(1);
    expect(published).toHaveLength(1);
    await expect(apply(bob, [add(id(), BOARD)], operationId)).rejects.toMatchObject({
      reason: 'OPERATION_ID_REUSED',
    });
  });

  it('rejects a batch for another board', async () => {
    const { apply } = setup();
    await expect(apply(alice, [add(id(), BOARD)], id(), BOARD, OTHER_BOARD)).rejects.toMatchObject({
      reason: 'BOARD_MISMATCH',
    });
  });

  it('viewer gets MindMapEditDeniedException; whiteboard board gets WRONG_BOARD_KIND', async () => {
    await expect(setup(false).apply(alice, [add(id(), BOARD)])).rejects.toThrow(
      MindMapEditDeniedException,
    );
    await expect(
      setup().apply(alice, [add(id(), WHITEBOARD)], id(), WHITEBOARD),
    ).rejects.toMatchObject({ reason: 'WRONG_BOARD_KIND', category: 'CONFLICT' });
    await expect(setup().apply(alice, [add(id(), BOARD)], id(), OTHER_BOARD)).rejects.toMatchObject(
      { reason: 'BOARD_NOT_FOUND', category: 'NOT_FOUND' },
    );
  });

  it('duplicate replay of a batch with MOVE_REJECTED returns the stored resolutions', async () => {
    const { apply, topics } = setup();
    const a = id();
    const c = id();
    topics.seed({ id: a, parentId: BOARD });
    topics.seed({ id: c, parentId: a });
    const operationId = id();
    const first = await apply(alice, [move(a, 1, c)], operationId);
    expect(first.resolutions).toEqual([{ topicId: a, kind: 'MOVE_REJECTED', parentId: BOARD }]);
    const replay = await apply(alice, [move(a, 1, c)], operationId);
    expect(replay).toEqual({ ...first, duplicate: true });
  });

  it('re-attaches ADD under a topic deleted earlier in the same batch', async () => {
    const { apply, topics } = setup();
    const a = id();
    topics.seed({ id: a, parentId: BOARD });
    const c = id();
    const result = await apply(alice, [del(a, 1), add(c, a)]);
    expect(result.resolutions).toEqual([{ topicId: c, kind: 'REATTACHED', parentId: BOARD }]);
    expect(topics.rows.get(c)).toMatchObject({ parentId: BOARD, deletedAt: null });
  });

  it('rejects RESTORE whose parent is not on this map', async () => {
    const { apply, topics } = setup();
    const a = id();
    topics.seed({ id: a, parentId: id(), deletedAt: NOW, version: 2 });
    await expect(apply(alice, [restore(a, 2)])).rejects.toMatchObject({
      reason: 'TOPIC_NOT_FOUND',
    });
  });

  it('an update that changes nothing bumps no version and reports nothing', async () => {
    const { apply, topics, maps } = setup();
    const a = id();
    topics.seed({ id: a, parentId: BOARD, title: 'Same' });
    const result = await apply(alice, [
      rename(a, 1, 'Same'),
      { type: 'UPDATE_MAP', expectedVersion: 1, payload: { changes: { layout: 'MAP' } } },
    ]);
    expect(result).toMatchObject({ topics: [], settings: null, revision: '1' });
    expect(topics.rows.get(a)?.version).toBe(1);
    expect(maps.props.version).toBe(1);
  });

  it('a deletion earlier in the batch frees room for an add at the limit', async () => {
    const { apply, topics } = setup();
    const a = id();
    topics.seed({ id: a, parentId: BOARD });
    for (let i = 2; i < 10_000; i++) topics.seed({ id: id(), parentId: BOARD });
    const fresh = id();
    await apply(alice, [del(a, 1), add(fresh, BOARD)]);
    expect(topics.rows.get(fresh)?.deletedAt).toBeNull();
  });

  it('RESTORE counts toward the topic limit', async () => {
    const { apply, topics } = setup();
    const a = id();
    topics.seed({ id: a, parentId: BOARD, deletedAt: NOW, version: 2 });
    for (let i = 1; i < 10_000; i++) topics.seed({ id: id(), parentId: BOARD });
    await expect(apply(alice, [restore(a, 2)])).rejects.toThrow(TopicLimitExceededException);
  });

  it('10 001st live topic is rejected', async () => {
    const { apply, topics } = setup();
    for (let i = 1; i < 10_000; i++) topics.seed({ id: id(), parentId: BOARD });
    await expect(apply(alice, [add(id(), BOARD)])).rejects.toThrow(TopicLimitExceededException);
  });
});

const CONTROLS: [{ dx: number; dy: number }, { dx: number; dy: number }] = [
  { dx: 10, dy: 0 },
  { dx: -10, dy: 0 },
];
const addRelationship = (relationshipId: string, from: string, to: string): MindMapOperation => ({
  type: 'ADD_RELATIONSHIP',
  relationshipId,
  payload: {
    fromTopicId: from,
    toTopicId: to,
    label: '',
    controls: CONTROLS,
    startArrow: 'NONE',
    endArrow: 'ARROW',
  },
});
const addBoundary = (boundaryId: string, parentTopicId: string, memberIds: string[]) =>
  ({
    type: 'ADD_BOUNDARY',
    boundaryId,
    payload: { parentTopicId, memberIds, title: '' },
  }) satisfies MindMapOperation;
const addSummary = (
  summaryId: string,
  topicId: string,
  parentTopicId: string,
  memberIds: string[],
): MindMapOperation => ({
  type: 'ADD_SUMMARY',
  summaryId,
  payload: { parentTopicId, memberIds, topicId, title: '' },
});
const detach = (topicId: string, expectedVersion: number, x = 100, y = 50): MindMapOperation => ({
  type: 'MOVE_TOPIC',
  topicId,
  expectedVersion,
  payload: { parentId: null, orderKey: 'a0', side: null, floatingPosition: { x, y } },
});

/** Root children `a1`..`aN` in sibling order. */
function seedChildren(topics: InMemoryTopics, n: number): string[] {
  const ids = Array.from({ length: n }, () => id());
  ids.forEach((topicId, i) => topics.seed({ id: topicId, parentId: BOARD, orderKey: `a${i + 1}` }));
  return ids;
}

describe('ApplyMindMapOperationsHandler – structure', () => {
  it('moving a boundary member to another parent shrinks the boundary (RANGE_NORMALISED)', async () => {
    const { apply, topics, ranges } = setup();
    const [a, b, c, x] = seedChildren(topics, 4) as [string, string, string, string];
    const boundary = id();
    const added = await apply(alice, [addBoundary(boundary, BOARD, [a, b, c])]);
    expect(added.boundaries).toMatchObject([{ id: boundary, memberIds: [a, b, c], version: 1 }]);

    const result = await apply(alice, [move(a, 1, x)]);
    expect(result.resolutions).toEqual([{ kind: 'RANGE_NORMALISED', rangeId: boundary }]);
    expect(result.boundaries).toMatchObject([
      { id: boundary, memberIds: [b, c], version: 2, deletedAt: null },
    ]);
    expect(ranges.rows.get(boundary)).toMatchObject({ memberIds: [b, c], version: 2 });
  });

  it('ADD_BOUNDARY normalises its members and rejects a range without live ordinary children', async () => {
    const { apply, topics } = setup();
    const [a, b, c] = seedChildren(topics, 3) as [string, string, string];
    const result = await apply(alice, [addBoundary(id(), BOARD, [a, c])]);
    expect(result.boundaries[0]!.memberIds).toEqual([a]);
    expect(result.resolutions).toEqual([
      { kind: 'RANGE_NORMALISED', rangeId: result.boundaries[0]!.id },
    ]);
    await expect(apply(alice, [addBoundary(id(), b, [a])])).rejects.toMatchObject({
      reason: 'RANGE_INVALID',
      category: 'RULE_VIOLATION',
    });
  });

  it('deleting the last member deletes the boundary', async () => {
    const { apply, topics, ranges } = setup();
    const [a] = seedChildren(topics, 2) as [string, string];
    const boundary = id();
    await apply(alice, [addBoundary(boundary, BOARD, [a])]);
    const result = await apply(alice, [del(a, 1)]);
    expect(result.boundaries).toMatchObject([
      { id: boundary, memberIds: [a], deletedAt: NOW.toISOString() },
    ]);
    expect(ranges.rows.get(boundary)?.deletedAt).toEqual(NOW);

    // Undo restores the member and the boundary together.
    const undo = await apply(alice, [
      { type: 'RESTORE_BOUNDARY', boundaryId: boundary, expectedVersion: 2, payload: {} },
      restore(a, 2),
    ]);
    expect(undo.resolutions).toEqual([]);
    expect(ranges.rows.get(boundary)).toMatchObject({ deletedAt: null, memberIds: [a] });
  });

  it('deleting a topic deletes its relationships; RESTORE_RELATIONSHIP with deleted other endpoint → RELATIONSHIP_DROPPED, batch commits', async () => {
    const { apply, topics, relationships } = setup();
    const [a, b, c] = seedChildren(topics, 3) as [string, string, string];
    const ab = id();
    const bc = id();
    await apply(alice, [addRelationship(ab, a, b), addRelationship(bc, b, c)]);

    const deleted = await apply(alice, [del(a, 1)]);
    expect(deleted.relationships).toMatchObject([
      { id: ab, deletedAt: NOW.toISOString(), version: 2 },
    ]);
    expect(relationships.rows.get(bc)?.deletedAt).toBeNull();

    const result = await apply(alice, [
      { type: 'RESTORE_RELATIONSHIP', relationshipId: ab, expectedVersion: 2, payload: {} },
      rename(c, 1, 'Still saved'),
    ]);
    expect(result.resolutions).toEqual([{ kind: 'RELATIONSHIP_DROPPED', relationshipId: ab }]);
    expect(result.revision).toBe('3');
    expect(relationships.rows.get(ab)?.deletedAt).toEqual(NOW);
    expect(topics.rows.get(c)?.title).toBe('Still saved');
  });

  it('relationship endpoints must be topics of the map; the 1 001st live relationship is rejected', async () => {
    const { apply, topics, relationships } = setup();
    const [a, b] = seedChildren(topics, 2) as [string, string];
    await expect(apply(alice, [addRelationship(id(), a, id())])).rejects.toMatchObject({
      reason: 'TOPIC_NOT_FOUND',
    });
    for (let i = 0; i < 1000; i++) relationships.seed({ id: id(), fromTopicId: a, toTopicId: b });
    await expect(apply(alice, [addRelationship(id(), a, b)])).rejects.toThrow(
      RelationshipLimitExceededException,
    );
  });

  it('ADD_SUMMARY creates summary topic with summaryId; DELETE_SUMMARY deletes the summary topic subtree', async () => {
    const { apply, topics, ranges, journal } = setup();
    const [a, b] = seedChildren(topics, 2) as [string, string];
    const summary = id();
    const summaryTopic = id();
    const added = await apply(alice, [
      {
        type: 'ADD_SUMMARY',
        summaryId: summary,
        payload: { parentTopicId: BOARD, memberIds: [a, b], topicId: summaryTopic, title: 'Sum' },
      },
    ]);
    expect(added.summaries).toMatchObject([
      { id: summary, parentTopicId: BOARD, memberIds: [a, b], topicId: summaryTopic, version: 1 },
    ]);
    expect(added.topics).toMatchObject([
      { id: summaryTopic, parentId: BOARD, summaryId: summary, title: 'Sum', version: 1 },
    ]);
    expect(journal.entries[0]!.result.summaries).toHaveLength(1);

    // The summary topic is not an ordinary child: it is never a range member.
    await expect(apply(alice, [addBoundary(id(), BOARD, [summaryTopic])])).rejects.toMatchObject({
      reason: 'RANGE_INVALID',
    });
    const child = id();
    await apply(alice, [add(child, summaryTopic)]);

    const deleted = await apply(alice, [
      { type: 'DELETE_SUMMARY', summaryId: summary, expectedVersion: 1, payload: {} },
    ]);
    expect(deleted.summaries).toMatchObject([{ id: summary, deletedAt: NOW.toISOString() }]);
    expect(deleted.topics.map((t) => t.id).sort()).toEqual([summaryTopic, child].sort());
    for (const t of [summaryTopic, child]) expect(topics.rows.get(t)?.deletedAt).toEqual(NOW);

    const restored = await apply(alice, [
      { type: 'RESTORE_SUMMARY', summaryId: summary, expectedVersion: 2, payload: {} },
    ]);
    expect(restored.topics.map((t) => t.id)).toEqual([summaryTopic]);
    expect(ranges.rows.get(summary)?.deletedAt).toBeNull();
    expect(topics.rows.get(child)?.deletedAt).toEqual(NOW);
  });

  it('RESTORE_SUMMARY under a deleted parent takes no topic slot; the summary and its topic stay deleted', async () => {
    const { apply, topics, ranges } = setup();
    const parent = id();
    topics.seed({ id: parent, parentId: BOARD });
    const a = id();
    topics.seed({ id: a, parentId: parent, orderKey: 'a1' });
    const summary = id();
    const summaryTopic = id();
    await apply(alice, [addSummary(summary, summaryTopic, parent, [a])]);
    await apply(alice, [del(parent, 1)]);
    // The map is full: restoring a live summary topic would exceed the limit.
    const live = [...topics.rows.values()].filter((r) => r.deletedAt === null).length;
    for (let i = live; i < 10_000; i++) topics.seed({ id: id(), parentId: BOARD });

    const outcome = await apply(alice, [
      { type: 'RESTORE_SUMMARY', summaryId: summary, expectedVersion: 2, payload: {} },
    ]).catch((error: unknown) => error);
    expect(outcome).not.toBeInstanceOf(TopicLimitExceededException);
    const result = outcome as MindMapOperationResult;
    expect(result.resolutions).toEqual([{ kind: 'RANGE_NORMALISED', rangeId: summary }]);
    expect(result.topics).toMatchObject([{ id: summaryTopic, deletedAt: NOW.toISOString() }]);
    expect(ranges.rows.get(summary)?.deletedAt).toEqual(NOW);
    expect(topics.rows.get(summaryTopic)?.deletedAt).toEqual(NOW);
  });

  it('deleting the summary topic deletes its summary; emptying the summary deletes its topic', async () => {
    const { apply, topics, ranges } = setup();
    const [a, b] = seedChildren(topics, 2) as [string, string];
    const addSummary = (summaryId: string, topicId: string, memberIds: string[]) =>
      ({
        type: 'ADD_SUMMARY',
        summaryId,
        payload: { parentTopicId: BOARD, memberIds, topicId, title: '' },
      }) satisfies MindMapOperation;
    const s1 = id();
    const t1 = id();
    const s2 = id();
    const t2 = id();
    await apply(alice, [addSummary(s1, t1, [a]), addSummary(s2, t2, [b])]);

    await apply(alice, [del(t1, 1)]);
    expect(ranges.rows.get(s1)?.deletedAt).toEqual(NOW);

    const result = await apply(alice, [del(b, 1)]);
    expect(result.summaries).toMatchObject([{ id: s2, deletedAt: NOW.toISOString() }]);
    expect(topics.rows.get(t2)?.deletedAt).toEqual(NOW);
  });

  it('detach to floating and re-attach', async () => {
    const { apply, topics } = setup();
    const [a] = seedChildren(topics, 1) as [string];
    const child = id();
    topics.seed({ id: child, parentId: a });

    const detached = await apply(alice, [detach(a, 1, 300, -40)]);
    expect(detached.topics).toMatchObject([
      { id: a, parentId: null, side: null, floatingPosition: { x: 300, y: -40 }, version: 2 },
    ]);
    // Attaching a floating topic under its own descendant is rejected for that operation only.
    const cycle = await apply(alice, [move(a, 2, child)]);
    expect(cycle.resolutions).toEqual([{ topicId: a, kind: 'MOVE_REJECTED', parentId: null }]);

    const attached = await apply(alice, [move(a, 2, BOARD)]);
    expect(attached.topics).toMatchObject([
      { id: a, parentId: BOARD, side: 'RIGHT', floatingPosition: null, version: 3 },
    ]);
  });

  it('adding under a deleted floating subtree re-attaches to the root', async () => {
    const { apply, topics } = setup();
    const floating = id();
    const child = id();
    topics.seed({ id: floating, parentId: null, floatingPosition: { x: 1, y: 2 }, deletedAt: NOW });
    topics.seed({ id: child, parentId: floating, deletedAt: NOW });
    const fresh = id();
    const result = await apply(alice, [add(fresh, child)]);
    expect(result.resolutions).toEqual([{ topicId: fresh, kind: 'REATTACHED', parentId: BOARD }]);
  });

  it('root cannot be detached; a summary topic cannot be detached or moved to another parent', async () => {
    const { apply, topics } = setup();
    const [a, b] = seedChildren(topics, 2) as [string, string];
    await expect(apply(alice, [detach(BOARD, 1)])).rejects.toThrow(RootTopicImmutableException);
    const summaryTopic = id();
    await apply(alice, [
      {
        type: 'ADD_SUMMARY',
        summaryId: id(),
        payload: { parentTopicId: BOARD, memberIds: [a], topicId: summaryTopic, title: '' },
      },
    ]);
    for (const op of [detach(summaryTopic, 1), move(summaryTopic, 1, b)])
      await expect(apply(alice, [op])).rejects.toMatchObject({
        reason: 'SUMMARY_TOPIC_FIXED',
        category: 'RULE_VIOLATION',
      });
  });

  it('stale UPDATE_BOUNDARY → conflict with current boundary', async () => {
    const { apply, topics } = setup();
    const [a] = seedChildren(topics, 1) as [string];
    const boundary = id();
    await apply(alice, [addBoundary(boundary, BOARD, [a])]);
    const update = (expectedVersion: number, title: string): MindMapOperation => ({
      type: 'UPDATE_BOUNDARY',
      boundaryId: boundary,
      expectedVersion,
      payload: { changes: { title } },
    });
    await apply(alice, [update(1, 'Server')]);
    const error = await apply(bob, [update(1, 'Mine')]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MindMapConflictException);
    expect((error as MindMapConflictException).conflicts).toMatchObject([
      { target: 'BOUNDARY', id: boundary, current: { title: 'Server', version: 2 } },
    ]);
  });

  it('adding a topic between two boundary members makes it a member (S12, RANGE_NORMALISED)', async () => {
    const { apply, topics, ranges } = setup();
    const [a, b] = seedChildren(topics, 2) as [string, string];
    const boundary = id();
    await apply(alice, [addBoundary(boundary, BOARD, [a, b])]);
    const between = id();
    const result = await apply(alice, [
      {
        type: 'ADD_TOPIC',
        topicId: between,
        payload: { parentId: BOARD, orderKey: 'a1V', side: null, title: 'Between' },
      },
    ]);
    expect(result.resolutions).toEqual([{ kind: 'RANGE_NORMALISED', rangeId: boundary }]);
    expect(result.boundaries).toMatchObject([
      { id: boundary, memberIds: [a, between, b], version: 2 },
    ]);
    expect(ranges.rows.get(boundary)?.memberIds).toEqual([a, between, b]);
  });

  it('Enter on the first member keeps a boundary over every member plus the new topic (S12)', async () => {
    const { apply, topics, ranges } = setup();
    const [c1, c2, c3, c4] = seedChildren(topics, 4) as [string, string, string, string];
    const boundary = id();
    await apply(alice, [addBoundary(boundary, BOARD, [c1, c2, c3, c4])]);
    const sibling = id();
    await apply(alice, [
      {
        type: 'ADD_TOPIC',
        topicId: sibling,
        payload: { parentId: BOARD, orderKey: 'a1V', side: null, title: '' },
      },
    ]);
    expect(ranges.rows.get(boundary)?.memberIds).toEqual([c1, sibling, c2, c3, c4]);
  });

  it('inserting a parent over a summary member keeps the summary, the new parent joins (S12)', async () => {
    const { apply, topics, ranges } = setup();
    const [c1, c2, c3, c4] = seedChildren(topics, 4) as [string, string, string, string];
    const summary = id();
    await apply(alice, [addSummary(summary, id(), BOARD, [c1, c2, c3, c4])]);
    const inserted = id();
    const result = await apply(alice, [
      {
        type: 'ADD_TOPIC',
        topicId: inserted,
        payload: { parentId: BOARD, orderKey: 'a2', side: null, title: '' },
      },
      {
        type: 'MOVE_TOPIC',
        topicId: c2,
        expectedVersion: 1,
        payload: { parentId: inserted, orderKey: 'a0', side: null, floatingPosition: null },
      },
    ]);
    expect(result.resolutions).toEqual([{ kind: 'RANGE_NORMALISED', rangeId: summary }]);
    expect(ranges.rows.get(summary)?.memberIds).toEqual([c1, inserted, c3, c4]);
  });

  /** Insert parent: the new parent takes the wrapped member's place and order key (as the web client does). */
  const insertParent = (parent: string, wrapped: string, orderKey: string): MindMapOperation[] => [
    {
      type: 'ADD_TOPIC',
      topicId: parent,
      payload: { parentId: BOARD, orderKey, side: null, title: '' },
    },
    {
      type: 'MOVE_TOPIC',
      topicId: wrapped,
      expectedVersion: 1,
      payload: { parentId: parent, orderKey: 'a0', side: null, floatingPosition: null },
    },
  ];
  /** Undo of insert parent: the member moves back, the new parent is deleted. */
  const unwrap = (parent: string, wrapped: string, orderKey: string): MindMapOperation[] => [
    {
      type: 'MOVE_TOPIC',
      topicId: wrapped,
      expectedVersion: 2,
      payload: { parentId: BOARD, orderKey, side: null, floatingPosition: null },
    },
    del(parent, 1),
  ];
  // The new parent shares the member's order key: ids on both sides of every child exercise the tiebreak.
  const LOW = '00000000-0000-4000-8000-000000000001';
  const HIGH = 'ffffffff-ffff-4fff-bfff-ffffffffffff';

  describe.each([
    { order: 'lower', parent: LOW },
    { order: 'higher', parent: HIGH },
  ])('insert parent and its undo ($order id than the members)', ({ parent }) => {
    it.each([
      { name: 'first', at: 0 },
      { name: 'last', at: 2 },
    ])(
      'over the $name member: the parent takes its place (S12b); undo puts the member back (S12c)',
      async ({ at }) => {
        const { apply, topics, ranges } = setup();
        const children = seedChildren(topics, 3);
        const wrapped = children[at]!;
        const orderKey = `a${at + 1}`;
        const boundary = id();
        await apply(alice, [addBoundary(boundary, BOARD, children)]);

        const wrappedResult = await apply(alice, insertParent(parent, wrapped, orderKey));
        const inPlace = children.map((c) => (c === wrapped ? parent : c));
        expect(wrappedResult.resolutions).toEqual([
          { kind: 'RANGE_NORMALISED', rangeId: boundary },
        ]);
        expect(ranges.rows.get(boundary)).toMatchObject({ memberIds: inPlace, version: 2 });

        // Undo as the web client sends it: the member moves back, the parent is deleted.
        const undone = await apply(alice, unwrap(parent, wrapped, orderKey));
        expect(undone.resolutions).toEqual([{ kind: 'RANGE_NORMALISED', rangeId: boundary }]);
        expect(ranges.rows.get(boundary)).toMatchObject({ memberIds: children, deletedAt: null });

        await apply(alice, [
          restore(parent, 2),
          {
            type: 'MOVE_TOPIC',
            topicId: wrapped,
            expectedVersion: 3,
            payload: { parentId: parent, orderKey: 'a0', side: null, floatingPosition: null },
          },
        ]);
        expect(ranges.rows.get(boundary)?.memberIds).toEqual(inPlace);
        // The same undo with an explicit UPDATE_BOUNDARY before the delete (the parent still a live sibling).
        const [moveBack, deleteParent] = unwrap(parent, wrapped, orderKey) as [
          MindMapOperation,
          MindMapOperation,
        ];
        await apply(alice, [
          { ...moveBack, expectedVersion: 4 } as MindMapOperation,
          {
            type: 'UPDATE_BOUNDARY',
            boundaryId: boundary,
            expectedVersion: 4,
            payload: { changes: { memberIds: children } },
          },
          { ...deleteParent, expectedVersion: 3 } as MindMapOperation,
        ]);
        expect(ranges.rows.get(boundary)).toMatchObject({ memberIds: children, deletedAt: null });
      },
    );

    it('over the only member: the boundary is kept over the parent; undo restores it (S12b, S12c)', async () => {
      const { apply, topics, ranges } = setup();
      const [, c2] = seedChildren(topics, 3) as [string, string, string];
      const boundary = id();
      await apply(alice, [addBoundary(boundary, BOARD, [c2])]);
      await apply(alice, insertParent(parent, c2, 'a2'));
      expect(ranges.rows.get(boundary)).toMatchObject({ memberIds: [parent], deletedAt: null });
      await apply(alice, unwrap(parent, c2, 'a2'));
      expect(ranges.rows.get(boundary)).toMatchObject({ memberIds: [c2], deletedAt: null });
    });
  });

  it('inserting a parent over the only summary member keeps the summary and its topic subtree (S12b)', async () => {
    const { apply, topics, ranges } = setup();
    const [, c2] = seedChildren(topics, 3) as [string, string, string];
    const summary = id();
    const summaryTopic = id();
    const child = id();
    await apply(alice, [
      addSummary(summary, summaryTopic, BOARD, [c2]),
      add(child, summaryTopic, 'Detail', null),
    ]);
    const parent = id();
    const result = await apply(alice, insertParent(parent, c2, 'a2'));
    expect(result.resolutions).toEqual([{ kind: 'RANGE_NORMALISED', rangeId: summary }]);
    expect(ranges.rows.get(summary)).toMatchObject({ memberIds: [parent], deletedAt: null });
    expect(topics.rows.get(summaryTopic)?.deletedAt).toBeNull();
    expect(topics.rows.get(child)).toMatchObject({ parentId: summaryTopic, deletedAt: null });

    await apply(alice, unwrap(parent, c2, 'a2'));
    expect(ranges.rows.get(summary)).toMatchObject({ memberIds: [c2], deletedAt: null });
    expect(topics.rows.get(child)?.deletedAt).toBeNull();
  });

  it('a topic moved in between members (from another parent or floating) or restored there joins (S12)', async () => {
    const { apply, topics, ranges } = setup();
    const [a, b, other] = seedChildren(topics, 3) as [string, string, string];
    const boundary = id();
    await apply(alice, [addBoundary(boundary, BOARD, [a, b])]);
    const nested = id();
    topics.seed({ id: nested, parentId: other, orderKey: 'a0' });
    const floating = id();
    topics.seed({ id: floating, parentId: null, floatingPosition: { x: 0, y: 0 } });
    const restored = id();
    topics.seed({ id: restored, parentId: BOARD, orderKey: 'a1x', deletedAt: NOW, version: 2 });
    const between = (topicId: string, orderKey: string): MindMapOperation => ({
      type: 'MOVE_TOPIC',
      topicId,
      expectedVersion: 1,
      payload: { parentId: BOARD, orderKey, side: null, floatingPosition: null },
    });
    await apply(alice, [between(nested, 'a1V'), between(floating, 'a1W'), restore(restored, 2)]);
    expect(ranges.rows.get(boundary)?.memberIds).toEqual([a, nested, floating, restored, b]);
  });

  it('reordering an existing sibling between members still splits the range (longest run)', async () => {
    const { apply, topics, ranges } = setup();
    const [a, b, c, x] = seedChildren(topics, 4) as [string, string, string, string];
    const boundary = id();
    await apply(alice, [addBoundary(boundary, BOARD, [a, b, c])]);
    await apply(alice, [
      {
        type: 'MOVE_TOPIC',
        topicId: x,
        expectedVersion: 1,
        payload: { parentId: BOARD, orderKey: 'a1V', side: null, floatingPosition: null },
      },
    ]);
    expect(ranges.rows.get(boundary)?.memberIds).toEqual([b, c]);
  });

  it('RESTORE_TOPIC of a summary topic also restores its summary', async () => {
    const { apply, topics, ranges } = setup();
    const [a, b] = seedChildren(topics, 2) as [string, string];
    const summary = id();
    const summaryTopic = id();
    await apply(alice, [addSummary(summary, summaryTopic, BOARD, [a, b])]);
    await apply(alice, [del(summaryTopic, 1)]);
    expect(ranges.rows.get(summary)?.deletedAt).toEqual(NOW);

    const result = await apply(alice, [restore(summaryTopic, 2)]);
    expect(result.resolutions).toEqual([]);
    expect(result.topics).toMatchObject([{ id: summaryTopic, deletedAt: null, parentId: BOARD }]);
    expect(result.summaries).toMatchObject([
      { id: summary, deletedAt: null, memberIds: [a, b], version: 3 },
    ]);
  });

  it('RESTORE_TOPIC of a summary topic whose parent is deleted is skipped; the undo of the parent restores both', async () => {
    const { apply, topics, ranges } = setup();
    const parent = id();
    topics.seed({ id: parent, parentId: BOARD });
    const a = id();
    const b = id();
    topics.seed({ id: a, parentId: parent, orderKey: 'a1' });
    topics.seed({ id: b, parentId: parent, orderKey: 'a2' });
    const summary = id();
    const summaryTopic = id();
    await apply(alice, [addSummary(summary, summaryTopic, parent, [a, b])]);
    const deleted = await apply(alice, [del(parent, 1)]);
    expect(deleted.topics.map((t) => t.id).sort()).toEqual([parent, a, b, summaryTopic].sort());
    expect(ranges.rows.get(summary)?.deletedAt).toEqual(NOW);

    // The summary topic alone: its parent is still deleted, so it stays deleted; the batch commits.
    const alone = await apply(alice, [restore(summaryTopic, 2), rename(BOARD, 1, 'Root')]);
    expect(alone.resolutions).toEqual([{ kind: 'RANGE_NORMALISED', rangeId: summary }]);
    // Both come back unchanged and still deleted, so an optimistic client restore is undone.
    expect(alone.topics.map((t) => t.id).sort()).toEqual([BOARD, summaryTopic].sort());
    expect(alone.topics.find((t) => t.id === summaryTopic)).toMatchObject({
      deletedAt: NOW.toISOString(),
      version: 2,
    });
    expect(alone.summaries).toMatchObject([
      { id: summary, deletedAt: NOW.toISOString(), version: 2 },
    ]);
    expect(topics.rows.get(summaryTopic)?.deletedAt).toEqual(NOW);
    expect(ranges.rows.get(summary)?.deletedAt).toEqual(NOW);

    // MM1 undo restores every topic of the deletion result (parent first).
    const undo = await apply(alice, [
      restore(parent, 2),
      restore(a, 2),
      restore(b, 2),
      restore(summaryTopic, 2),
    ]);
    expect(undo.resolutions).toEqual([]);
    expect(topics.rows.get(summaryTopic)).toMatchObject({ deletedAt: null, parentId: parent });
    expect(ranges.rows.get(summary)).toMatchObject({ deletedAt: null, memberIds: [a, b] });
  });

  it('ADD_RELATIONSHIP with a deleted endpoint is dropped; the batch commits', async () => {
    const { apply, topics, relationships } = setup();
    const [a] = seedChildren(topics, 1) as [string];
    const gone = id();
    topics.seed({ id: gone, parentId: BOARD, deletedAt: NOW, version: 2 });
    const relationshipId = id();
    const result = await apply(alice, [
      addRelationship(relationshipId, a, gone),
      rename(a, 1, 'Saved'),
    ]);
    expect(result.resolutions).toEqual([{ kind: 'RELATIONSHIP_DROPPED', relationshipId }]);
    expect(result.relationships).toEqual([]);
    expect(relationships.rows.has(relationshipId)).toBe(false);
    expect(topics.rows.get(a)?.title).toBe('Saved');
  });

  it('RESTORE_RELATIONSHIP counts toward the relationship limit', async () => {
    const { apply, topics, relationships } = setup();
    const [a, b] = seedChildren(topics, 2) as [string, string];
    const deleted = id();
    relationships.seed({ id: deleted, fromTopicId: a, toTopicId: b });
    relationships.rows.set(deleted, {
      ...relationships.rows.get(deleted)!,
      deletedAt: NOW,
      version: 2,
    });
    for (let i = 0; i < 1000; i++) relationships.seed({ id: id(), fromTopicId: a, toTopicId: b });
    await expect(
      apply(alice, [
        { type: 'RESTORE_RELATIONSHIP', relationshipId: deleted, expectedVersion: 2, payload: {} },
      ]),
    ).rejects.toThrow(RelationshipLimitExceededException);
  });

  it('restoring a live relationship or boundary is a rule violation', async () => {
    const { apply, topics, relationships } = setup();
    const [a, b] = seedChildren(topics, 2) as [string, string];
    const relationshipId = id();
    relationships.seed({ id: relationshipId, fromTopicId: a, toTopicId: b });
    await expect(
      apply(alice, [
        { type: 'RESTORE_RELATIONSHIP', relationshipId, expectedVersion: 1, payload: {} },
      ]),
    ).rejects.toMatchObject({ reason: 'RELATIONSHIP_NOT_DELETED', category: 'RULE_VIOLATION' });
    const boundary = id();
    await apply(alice, [addBoundary(boundary, BOARD, [a])]);
    await expect(
      apply(alice, [
        { type: 'RESTORE_BOUNDARY', boundaryId: boundary, expectedVersion: 1, payload: {} },
      ]),
    ).rejects.toMatchObject({ reason: 'RANGE_NOT_DELETED', category: 'RULE_VIOLATION' });
  });

  it('UPDATE_BOUNDARY / UPDATE_SUMMARY normalise memberIds and reject an empty range', async () => {
    const { apply, topics } = setup();
    const [a, b, c] = seedChildren(topics, 3) as [string, string, string];
    const boundary = id();
    const summary = id();
    await apply(alice, [addBoundary(boundary, BOARD, [a]), addSummary(summary, id(), BOARD, [a])]);
    const updated = await apply(alice, [
      {
        type: 'UPDATE_BOUNDARY',
        boundaryId: boundary,
        expectedVersion: 1,
        payload: { changes: { memberIds: [a, c], title: 'T' } },
      },
      {
        type: 'UPDATE_SUMMARY',
        summaryId: summary,
        expectedVersion: 1,
        payload: { changes: { memberIds: [b, c] } },
      },
    ]);
    expect(updated.boundaries).toMatchObject([
      { id: boundary, memberIds: [a], title: 'T', version: 2 },
    ]);
    expect(updated.summaries).toMatchObject([{ id: summary, memberIds: [b, c], version: 2 }]);
    expect(updated.resolutions).toEqual([{ kind: 'RANGE_NORMALISED', rangeId: boundary }]);

    await expect(
      apply(alice, [
        {
          type: 'UPDATE_SUMMARY',
          summaryId: summary,
          expectedVersion: 2,
          payload: { changes: { memberIds: [id()] } },
        },
      ]),
    ).rejects.toMatchObject({ reason: 'RANGE_INVALID' });
  });

  it('stale or missing relationship → RELATIONSHIP conflict with current state or null', async () => {
    const { apply, topics, relationships } = setup();
    const [a, b] = seedChildren(topics, 2) as [string, string];
    const relationshipId = id();
    relationships.seed({ id: relationshipId, fromTopicId: a, toTopicId: b });
    const missing = id();
    const update = (target: string, expectedVersion: number): MindMapOperation => ({
      type: 'UPDATE_RELATIONSHIP',
      relationshipId: target,
      expectedVersion,
      payload: { changes: { label: 'x' } },
    });
    const error = await apply(alice, [update(relationshipId, 3), update(missing, 1)]).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(MindMapConflictException);
    expect((error as MindMapConflictException).conflicts).toMatchObject([
      { target: 'RELATIONSHIP', id: relationshipId, current: { version: 1, fromTopicId: a } },
      { target: 'RELATIONSHIP', id: missing, current: null },
    ]);
  });

  it('a duplicate replay returns the stored structure changes', async () => {
    const { apply, topics } = setup();
    const [a, b] = seedChildren(topics, 2) as [string, string];
    const operationId = id();
    const ops = [addRelationship(id(), a, b), addBoundary(id(), BOARD, [a, b])];
    const first = await apply(alice, ops, operationId);
    expect(await apply(alice, ops, operationId)).toEqual({ ...first, duplicate: true });
  });
});

describe('mind map view state', () => {
  it('any viewer saves their own collapsed ids; foreign ids are filtered out', async () => {
    const { topics, saveView, getView } = setup(false);
    const a = id();
    topics.seed({ id: a, parentId: BOARD });
    const foreign = id();
    topics.seed({ id: foreign, parentId: null, boardId: OTHER_BOARD });
    await saveView.execute(new SaveMindMapViewStateCommand(bob, BOARD, [a, foreign, id(), a]));
    expect(await getView.execute(new GetMindMapViewStateQuery(bob, BOARD))).toEqual({
      collapsed: [a],
    });
    expect(await getView.execute(new GetMindMapViewStateQuery(alice, BOARD))).toEqual({
      collapsed: [],
    });
  });
});

describe('GetMindMapChangesHandler', () => {
  it('clamps the limit and reports hasMore', async () => {
    const requested: number[] = [];
    const readModel: MindMapReadModel = {
      snapshot: () => Promise.reject(new Error('unused')),
      changes: (_boardId, _after, limit) => {
        requested.push(limit);
        const operations = Array.from({ length: Math.min(limit, 3) }, (_, i) => ({
          operationId: id(),
          revision: String(i + 1),
          actorId: alice,
          clientId: 'client-1',
          operations: [],
          topics: [],
          relationships: [],
          boundaries: [],
          summaries: [],
          settings: null,
          createdAt: NOW.toISOString(),
        }));
        return Promise.resolve({ revision: 3n, operations });
      },
    };
    const directory: BoardDirectory = {
      access: (boardId) =>
        Promise.resolve({
          boardId,
          workspaceId: 'ws',
          kind: 'MIND_MAP',
          canView: true,
          canEdit: false,
          canComment: false,
          canManage: false,
          archived: false,
        }),
      viewers: () => Promise.resolve([]),
      describe: () => Promise.resolve(null),
    };
    const handler = new GetMindMapChangesHandler(new MindMapAccess(directory), readModel);

    const page = await handler.execute(new GetMindMapChangesQuery(alice, BOARD, 0n, 2));
    expect(page).toMatchObject({ boardId: BOARD, revision: '3', hasMore: true });
    expect(page.operations).toHaveLength(2);
    const all = await handler.execute(new GetMindMapChangesQuery(alice, BOARD, 0n, 0));
    expect(all).toMatchObject({ hasMore: true });
    expect(all.operations).toHaveLength(1);
    await handler.execute(new GetMindMapChangesQuery(alice, BOARD, 0n, 1_000_000));
    expect(requested).toEqual([3, 2, MAX_OPERATIONS_PAGE + 1]);
  });
});
