import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';

import {
  BOARD_CONTENT_COPIERS,
  type BoardContentCopier,
  type BoardContentCopierRegistry,
  type BoardContentCopyInput,
} from '../../../shared/application';
import type { UserId } from '../../../shared/domain';
import {
  MIND_MAP_JOURNAL,
  MIND_MAP_REPOSITORY,
  MindMap,
  type MindMapContent,
  type MindMapJournal,
  type MindMapJournalResult,
  type MindMapRepository,
  Relationship,
  Topic,
  TopicRange,
} from '../domain';

/** Client id of the journal entry that starts a copied map (never a browser tab). */
export const COPY_CLIENT_ID = 'server-copy';

/**
 * Copies a mind map into a duplicated board (`BoardContentCopier` for `MIND_MAP`), inside the duplicate transaction.
 *
 * Locks the source map first (the same row lock a batch takes), so the copy is a snapshot of exactly one source
 * revision: a concurrent batch either committed before (and is copied) or waits until the duplicate commits. Every
 * live topic, relationship, boundary and summary gets a new id (the source root becomes the copy's root, id = target
 * board id) and starts at version 1, created by the actor. The copy's map starts at revision 1 with the source
 * settings (settings version 1), journalled as one `COPY` entry with no changed states (clients load the snapshot;
 * nothing is replayed). View states (personal folding) and the source journal are not copied.
 */
@Injectable()
export class CopyMindMapContent implements BoardContentCopier, OnModuleInit {
  readonly kind = 'MIND_MAP' as const;

  constructor(
    @Inject(BOARD_CONTENT_COPIERS) private readonly registry: BoardContentCopierRegistry,
    @Inject(MIND_MAP_REPOSITORY) private readonly maps: MindMapRepository,
    @Inject(MIND_MAP_JOURNAL) private readonly journal: MindMapJournal,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async copy(input: BoardContentCopyInput): Promise<void> {
    const { sourceBoardId, targetBoardId, now } = input;
    const actor = input.actorId as UserId;
    const source = await this.maps.lock(sourceBoardId, now);
    const content = await this.maps.liveContent(sourceBoardId);

    const map = MindMap.restore({
      ...source.toSnapshot(),
      boardId: targetBoardId,
      version: 1,
      revision: 1n,
      updatedAt: now,
    });
    await this.maps.copyMap(
      map,
      remapContent(content, { sourceBoardId, targetBoardId, actor, now }),
    );
    await this.journal.append({
      operationId: crypto.randomUUID(),
      boardId: targetBoardId,
      revision: 1n,
      baseRevision: 0n,
      actorId: actor,
      clientId: COPY_CLIENT_ID,
      type: 'COPY',
      payload: { sourceBoardId, sourceRevision: source.revision.toString() },
      result: {
        topics: [],
        relationships: [],
        boundaries: [],
        summaries: [],
        settings: null,
        resolutions: [],
      } satisfies MindMapJournalResult,
      createdAt: now,
    });
  }
}

/**
 * The content with new ids on the target board. References are remapped through the same tables; an object whose
 * reference points outside the live tree (which a consistent map never has) is left out rather than left dangling.
 */
function remapContent(
  content: MindMapContent,
  target: { sourceBoardId: string; targetBoardId: string; actor: UserId; now: Date },
): MindMapContent {
  const { sourceBoardId, targetBoardId, actor, now } = target;
  const stamps = { version: 1, createdAt: now, updatedAt: now, deletedAt: null };

  // Topics reachable from the root or a floating topic through live parents, with their new ids.
  const children = new Map<string | null, Topic[]>();
  for (const topic of content.topics)
    children.set(topic.parentId, [...(children.get(topic.parentId) ?? []), topic]);
  const topicIds = new Map<string, string>();
  const reached: Topic[] = [];
  for (let frontier = children.get(null) ?? []; frontier.length > 0;) {
    const next: Topic[] = [];
    for (const topic of frontier) {
      if (topicIds.has(topic.id)) continue;
      topicIds.set(topic.id, topic.id === sourceBoardId ? targetBoardId : crypto.randomUUID());
      reached.push(topic);
      next.push(...(children.get(topic.id) ?? []));
    }
    frontier = next;
  }

  const relationships = content.relationships.flatMap((relationship) => {
    const r = relationship.toSnapshot();
    const from = topicIds.get(r.fromTopicId);
    const to = topicIds.get(r.toTopicId);
    if (!from || !to) return [];
    return [
      Relationship.restore({
        ...r,
        ...stamps,
        id: crypto.randomUUID(),
        boardId: targetBoardId,
        fromTopicId: from,
        toTopicId: to,
      }),
    ];
  });

  const rangeIds = new Map<string, string>();
  const ranges = content.ranges.flatMap((range) => {
    const r = range.toSnapshot();
    const parent = topicIds.get(r.parentTopicId);
    const members = r.memberIds.flatMap((id) => topicIds.get(id) ?? []);
    const summaryTopic = r.topicId === null ? null : topicIds.get(r.topicId);
    if (!parent || members.length === 0 || summaryTopic === undefined) return [];
    const id = crypto.randomUUID();
    rangeIds.set(r.id, id);
    return [
      TopicRange.restore({
        ...r,
        ...stamps,
        id,
        boardId: targetBoardId,
        parentTopicId: parent,
        memberIds: members,
        topicId: summaryTopic,
      }),
    ];
  });

  const topics = reached.map((topic) => {
    const t = topic.toSnapshot();
    return Topic.restore({
      ...t,
      ...stamps,
      id: topicIds.get(t.id)!,
      boardId: targetBoardId,
      parentId: t.parentId === null ? null : topicIds.get(t.parentId)!,
      summaryId: t.summaryId === null ? null : (rangeIds.get(t.summaryId) ?? null),
      createdBy: actor,
      updatedBy: actor,
    });
  });

  return { topics, relationships, ranges };
}
