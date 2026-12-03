import type { BoardContentCopier, BoardContentCopierRegistry } from '../../../shared/application';
import { UserId } from '../../../shared/domain';
import {
  MindMap,
  type MindMapContent,
  type MindMapJournal,
  type MindMapJournalEntry,
  type MindMapProps,
  type MindMapRepository,
  Relationship,
  type RelationshipProps,
  Topic,
  type TopicProps,
  TopicRange,
  type TopicRangeProps,
  compareSiblings,
} from '../domain';
import { CopyMindMapContent } from './copy-mindmap-content';

const SOURCE = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const TARGET = '1b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const alice = UserId.generate();
const bob = UserId.generate();
const EARLIER = new Date('2026-11-01T10:00:00Z');
const NOW = new Date('2026-12-03T10:00:00Z');
const id = (): string => crypto.randomUUID();

/** In-memory maps of several boards; `lock` records the order of calls. */
class InMemoryMaps implements MindMapRepository {
  readonly maps = new Map<string, MindMapProps>();
  readonly topics: TopicProps[] = [];
  readonly relationships: RelationshipProps[] = [];
  readonly ranges: TopicRangeProps[] = [];
  readonly calls: string[] = [];

  lock(boardId: string): Promise<MindMap> {
    this.calls.push(`lock:${boardId}`);
    const props = this.maps.get(boardId);
    if (!props) throw new Error('no map');
    return Promise.resolve(MindMap.restore(props));
  }
  save(map: MindMap): Promise<void> {
    this.maps.set(map.boardId, map.toSnapshot());
    return Promise.resolve();
  }
  liveContent(boardId: string): Promise<MindMapContent> {
    this.calls.push(`read:${boardId}`);
    const live = <T extends { boardId: string; deletedAt: Date | null }>(rows: T[]) =>
      rows.filter((r) => r.boardId === boardId && r.deletedAt === null);
    return Promise.resolve({
      topics: live(this.topics).map((r) => Topic.restore(r)),
      relationships: live(this.relationships).map((r) => Relationship.restore(r)),
      ranges: live(this.ranges).map((r) => TopicRange.restore(r)),
    });
  }
  copyMap(map: MindMap, content: MindMapContent): Promise<void> {
    this.calls.push(`copy:${map.boardId}`);
    if (this.maps.has(map.boardId)) throw new Error('map exists');
    this.maps.set(map.boardId, map.toSnapshot());
    this.topics.push(...content.topics.map((t) => t.toSnapshot()));
    this.relationships.push(...content.relationships.map((r) => r.toSnapshot()));
    this.ranges.push(...content.ranges.map((r) => r.toSnapshot()));
    return Promise.resolve();
  }
  of<T extends { boardId: string }>(rows: T[], boardId: string): T[] {
    return rows.filter((r) => r.boardId === boardId);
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

class Registry implements BoardContentCopierRegistry {
  readonly copiers: BoardContentCopier[] = [];
  register(copier: BoardContentCopier): void {
    this.copiers.push(copier);
  }
  copierFor(kind: 'WHITEBOARD' | 'MIND_MAP'): BoardContentCopier | null {
    return this.copiers.find((c) => c.kind === kind) ?? null;
  }
}

const topic = (props: Partial<TopicProps> & { id: string; parentId: string | null }) => ({
  boardId: SOURCE,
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
  version: 4,
  createdBy: bob,
  updatedBy: bob,
  createdAt: EARLIER,
  updatedAt: EARLIER,
  deletedAt: null,
  ...props,
});

function setup() {
  const maps = new InMemoryMaps();
  const journal = new InMemoryJournal();
  const registry = new Registry();
  maps.maps.set(SOURCE, {
    ...MindMap.initial(SOURCE, EARLIER).toSnapshot(),
    layout: 'LOGIC_RIGHT',
    theme: 'ocean',
    branchColoring: 'RAINBOW_FILL',
    lineStyle: 'ELBOW',
    spacing: 'COMPACT',
    lineWidth: 'THICK',
    taperedBranches: true,
    fontFamily: 'HANDWRITTEN',
    backgroundPattern: 'GRID',
    version: 7,
    revision: 12n,
  });
  const copier = new CopyMindMapContent(registry, maps, journal);
  return { maps, journal, registry, copier };
}

describe('CopyMindMapContent', () => {
  it('registers itself as the MIND_MAP copier on module init', () => {
    const { registry, copier } = setup();
    copier.onModuleInit();
    expect(registry.copierFor('MIND_MAP')).toBe(copier);
    expect(registry.copierFor('WHITEBOARD')).toBeNull();
  });

  it('copies tree with remapped ids, root id = target board id, relationships and ranges remapped, summary topics keep summaryId mapping', async () => {
    const { maps, journal, copier } = setup();
    const [a, b, c, floating, summaryTopic, deleted] = [id(), id(), id(), id(), id(), id()];
    const [relationship, deletedRelationship, boundary, summary] = [id(), id(), id(), id()];
    maps.topics.push(
      topic({ id: SOURCE, parentId: null, title: 'Root title', style: { fill: '#ff0000' } }),
      topic({
        id: a,
        parentId: SOURCE,
        orderKey: 'a0',
        side: 'LEFT',
        title: 'A',
        note: 'Note',
        markers: ['priority-1'] as TopicProps['markers'],
        labels: ['x'],
        hyperlink: 'https://example.com',
        image: { assetId: id(), width: 120 },
        style: { bold: true, lineColor: '#00ff00', borderStyle: 'DASHED' },
      }),
      topic({ id: b, parentId: a, orderKey: 'a1', title: 'B' }),
      topic({ id: c, parentId: a, orderKey: 'a2', title: 'C' }),
      topic({ id: floating, parentId: null, title: 'F', floatingPosition: { x: 250.5, y: -80 } }),
      topic({ id: summaryTopic, parentId: a, orderKey: 'a3', title: 'Sum', summaryId: summary }),
      topic({ id: deleted, parentId: a, orderKey: 'a4', title: 'Gone', deletedAt: EARLIER }),
    );
    const controls: RelationshipProps['controls'] = [
      { dx: 40, dy: -20 },
      { dx: -40, dy: 20 },
    ];
    const rel = (rid: string, deletedAt: Date | null): RelationshipProps => ({
      id: rid,
      boardId: SOURCE,
      fromTopicId: b,
      toTopicId: floating,
      label: 'causes',
      controls,
      startArrow: 'NONE',
      endArrow: 'ARROW',
      version: 3,
      createdAt: EARLIER,
      updatedAt: EARLIER,
      deletedAt,
    });
    maps.relationships.push(rel(relationship, null), rel(deletedRelationship, EARLIER));
    const range = (props: Partial<TopicRangeProps> & { id: string }): TopicRangeProps => ({
      boardId: SOURCE,
      kind: 'BOUNDARY',
      parentTopicId: a,
      memberIds: [b, c],
      topicId: null,
      title: '',
      version: 2,
      createdAt: EARLIER,
      updatedAt: EARLIER,
      deletedAt: null,
      ...props,
    });
    maps.ranges.push(
      range({ id: boundary, title: 'Group' }),
      range({ id: summary, kind: 'SUMMARY', memberIds: [b, c], topicId: summaryTopic }),
    );

    await copier.copy({ sourceBoardId: SOURCE, targetBoardId: TARGET, actorId: alice, now: NOW });

    // The source map is locked before anything is read.
    expect(maps.calls).toEqual([`lock:${SOURCE}`, `read:${SOURCE}`, `copy:${TARGET}`]);

    const copied = maps.of(maps.topics, TARGET);
    expect(copied).toHaveLength(6);
    const byTitle = (title: string) => copied.find((t) => t.title === title)!;
    const sourceIds = new Set([SOURCE, a, b, c, floating, summaryTopic, deleted]);
    for (const t of copied) {
      expect(t).toMatchObject({
        boardId: TARGET,
        version: 1,
        createdBy: alice,
        updatedBy: alice,
        createdAt: NOW,
        updatedAt: NOW,
        deletedAt: null,
      });
      if (t.id !== TARGET) expect(sourceIds.has(t.id)).toBe(false);
    }
    expect(new Set(copied.map((t) => t.id)).size).toBe(6);
    const root = byTitle('Root title');
    expect(root).toMatchObject({ id: TARGET, parentId: null, style: { fill: '#ff0000' } });
    const copiedA = byTitle('A');
    expect(copiedA).toMatchObject({
      parentId: TARGET,
      orderKey: 'a0',
      side: 'LEFT',
      note: 'Note',
      markers: ['priority-1'],
      labels: ['x'],
      hyperlink: 'https://example.com',
      image: maps.topics.find((t) => t.id === a)!.image,
      style: { bold: true, lineColor: '#00ff00', borderStyle: 'DASHED' },
    });
    expect(byTitle('B')).toMatchObject({ parentId: copiedA.id, orderKey: 'a1' });
    expect(byTitle('C')).toMatchObject({ parentId: copiedA.id, orderKey: 'a2' });
    expect(byTitle('F')).toMatchObject({
      parentId: null,
      floatingPosition: { x: 250.5, y: -80 },
    });

    const [copiedRelationship, ...otherRelationships] = maps.of(maps.relationships, TARGET);
    expect(otherRelationships).toEqual([]);
    expect(copiedRelationship).toMatchObject({
      fromTopicId: byTitle('B').id,
      toTopicId: byTitle('F').id,
      label: 'causes',
      controls,
      startArrow: 'NONE',
      endArrow: 'ARROW',
      version: 1,
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: null,
    });
    expect([relationship, deletedRelationship]).not.toContain(copiedRelationship!.id);

    const ranges = maps.of(maps.ranges, TARGET);
    const copiedBoundary = ranges.find((r) => r.kind === 'BOUNDARY')!;
    const copiedSummary = ranges.find((r) => r.kind === 'SUMMARY')!;
    expect(copiedBoundary).toMatchObject({
      parentTopicId: copiedA.id,
      memberIds: [byTitle('B').id, byTitle('C').id],
      title: 'Group',
      version: 1,
    });
    expect(copiedSummary).toMatchObject({
      parentTopicId: copiedA.id,
      memberIds: [byTitle('B').id, byTitle('C').id],
      topicId: byTitle('Sum').id,
      version: 1,
    });
    expect([boundary, summary]).not.toContain(copiedBoundary.id);
    expect([boundary, summary]).not.toContain(copiedSummary.id);
    expect(byTitle('Sum').summaryId).toBe(copiedSummary.id);
    expect(byTitle('A').summaryId).toBeNull();

    // Settings carry over; the copy starts at revision 1 with settings version 1.
    expect(maps.maps.get(TARGET)).toEqual({
      ...maps.maps.get(SOURCE)!,
      boardId: TARGET,
      version: 1,
      revision: 1n,
      updatedAt: NOW,
    });
    // The source is unchanged.
    expect(maps.maps.get(SOURCE)!.revision).toBe(12n);
    expect(maps.of(maps.topics, SOURCE)).toHaveLength(7);

    expect(journal.entries).toHaveLength(1);
    const [entry] = journal.entries;
    expect(entry).toEqual({
      operationId: expect.stringMatching(/^[0-9a-f-]{36}$/) as string,
      boardId: TARGET,
      revision: 1n,
      baseRevision: 0n,
      actorId: alice,
      clientId: 'server-copy',
      type: 'COPY',
      payload: { sourceBoardId: SOURCE, sourceRevision: '12' },
      result: {
        topics: [],
        relationships: [],
        boundaries: [],
        summaries: [],
        settings: null,
        resolutions: [],
      },
      createdAt: NOW,
    });
  });

  it('copies a never edited map as its root only', async () => {
    const { maps, copier } = setup();
    maps.topics.push(topic({ id: SOURCE, parentId: null, title: 'Central Topic' }));
    await copier.copy({ sourceBoardId: SOURCE, targetBoardId: TARGET, actorId: alice, now: NOW });
    expect(maps.of(maps.topics, TARGET)).toEqual([
      expect.objectContaining({ id: TARGET, parentId: null, title: 'Central Topic' }),
    ]);
  });

  it('keeps the sibling order of topics sharing an order key (re-keys the tied ones, the others keep theirs)', async () => {
    const { maps, copier } = setup();
    // The source breaks the ties by id; the copy's random ids would not.
    const tied = ['1', '2', '3', '4', '5'].map(
      (digit) => `${digit}0000000-0000-4000-8000-000000000000`,
    );
    maps.topics.push(
      topic({ id: SOURCE, parentId: null }),
      topic({ id: id(), parentId: SOURCE, orderKey: 'a0', title: 'first' }),
      ...tied.map((tid, i) =>
        topic({ id: tid, parentId: SOURCE, orderKey: 'a1', title: `tie ${i}` }),
      ),
      topic({ id: id(), parentId: SOURCE, orderKey: 'a2', title: 'last' }),
    );
    await copier.copy({ sourceBoardId: SOURCE, targetBoardId: TARGET, actorId: alice, now: NOW });

    const children = maps
      .of(maps.topics, TARGET)
      .filter((t) => t.parentId === TARGET)
      .sort(compareSiblings);
    expect(children.map((t) => t.title)).toEqual([
      'first',
      'tie 0',
      'tie 1',
      'tie 2',
      'tie 3',
      'tie 4',
      'last',
    ]);
    expect(new Set(children.map((t) => t.orderKey)).size).toBe(children.length);
    expect(children[0]!.orderKey).toBe('a0');
    expect(children[1]!.orderKey).toBe('a1');
    expect(children[6]!.orderKey).toBe('a2');
  });
});
