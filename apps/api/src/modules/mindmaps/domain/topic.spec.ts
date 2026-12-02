import { UserId } from '../../../shared/domain';
import { RootTopicImmutableException, TopicVersionConflictException } from './mindmap.exceptions';
import { Topic } from './topic';

const BOARD = '11111111-1111-4111-8111-111111111111';
const CHILD = '22222222-2222-4222-8222-222222222222';
const actor = UserId.generate();
const now = new Date('2026-01-01T00:00:00Z');
const later = new Date('2026-01-02T00:00:00Z');

function root(): Topic {
  return Topic.create({
    id: BOARD,
    boardId: BOARD,
    parentId: null,
    orderKey: 'a0',
    side: null,
    title: 'Root',
    actorId: actor,
    now,
  });
}

function child(): Topic {
  return Topic.create({
    id: CHILD,
    boardId: BOARD,
    parentId: BOARD,
    orderKey: 'a0',
    side: 'RIGHT',
    title: 'Child',
    actorId: actor,
    now,
  });
}

describe('Topic', () => {
  it('identifies the root by id === boardId', () => {
    expect(root().isRoot).toBe(true);
    expect(child().isRoot).toBe(false);
  });

  it('renames the root', () => {
    const topic = root();
    topic.rename('Renamed', actor, later);
    expect(topic.title).toBe('Renamed');
  });

  it('rejects move and delete of the root', () => {
    const topic = root();
    expect(() => topic.move({ parentId: CHILD, orderKey: 'a1', side: null }, actor, now)).toThrow(
      RootTopicImmutableException,
    );
    expect(() => topic.delete(actor, now)).toThrow(RootTopicImmutableException);
  });

  it('increments the version on every change', () => {
    const topic = child();
    expect(topic.version).toBe(1);
    topic.rename('New', actor, later);
    expect(topic.version).toBe(2);
    topic.move({ parentId: BOARD, orderKey: 'a1', side: 'LEFT' }, actor, later);
    expect(topic.version).toBe(3);
    expect(topic.side).toBe('LEFT');
  });

  it('requireVersion throws on a stale version', () => {
    const topic = child();
    topic.rename('New', actor, later);
    expect(() => topic.requireVersion(1)).toThrow(TopicVersionConflictException);
    expect(() => topic.requireVersion(2)).not.toThrow();
  });

  it('deletes softly and undeletes', () => {
    const topic = child();
    topic.delete(actor, later);
    expect(topic.deletedAt).toEqual(later);
    topic.undelete(actor, later);
    expect(topic.deletedAt).toBeNull();
    expect(topic.version).toBe(3);
  });
});
