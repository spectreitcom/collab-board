import { UserId } from '../../../shared/domain';
import {
  RootTopicImmutableException,
  SummaryTopicFixedException,
  TopicVersionConflictException,
} from './mindmap.exceptions';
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

  it('rejects move, detach and delete of the root', () => {
    const topic = root();
    expect(() => topic.attach({ parentId: CHILD, orderKey: 'a1', side: null }, actor, now)).toThrow(
      RootTopicImmutableException,
    );
    expect(() => topic.detach({ x: 0, y: 0 }, 'a1', actor, now)).toThrow(
      RootTopicImmutableException,
    );
    expect(() => topic.delete(actor, now)).toThrow(RootTopicImmutableException);
  });

  it('detaches to a floating position and attaches again', () => {
    const topic = child();
    topic.detach({ x: 120, y: -30 }, 'a5', actor, later);
    expect(topic.toSnapshot()).toMatchObject({
      parentId: null,
      side: null,
      orderKey: 'a5',
      floatingPosition: { x: 120, y: -30 },
      version: 2,
    });
    topic.attach({ parentId: BOARD, orderKey: 'a1', side: 'LEFT' }, actor, later);
    expect(topic.toSnapshot()).toMatchObject({
      parentId: BOARD,
      side: 'LEFT',
      floatingPosition: null,
      version: 3,
    });
  });

  it('keeps a summary topic under its parent', () => {
    const topic = Topic.create({
      id: CHILD,
      boardId: BOARD,
      parentId: BOARD,
      orderKey: 'a0',
      side: 'RIGHT',
      title: 'Summary',
      summaryId: '33333333-3333-4333-8333-333333333333',
      actorId: actor,
      now,
    });
    expect(() => topic.detach({ x: 0, y: 0 }, 'a0', actor, now)).toThrow(
      SummaryTopicFixedException,
    );
    const other = '44444444-4444-4444-8444-444444444444';
    expect(() => topic.attach({ parentId: other, orderKey: 'a0', side: null }, actor, now)).toThrow(
      SummaryTopicFixedException,
    );
  });

  it('increments the version on every change', () => {
    const topic = child();
    expect(topic.version).toBe(1);
    topic.rename('New', actor, later);
    expect(topic.version).toBe(2);
    topic.attach({ parentId: BOARD, orderKey: 'a1', side: 'LEFT' }, actor, later);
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

  it('starts with empty content', () => {
    expect(child().toSnapshot()).toMatchObject({
      note: '',
      markers: [],
      labels: [],
      hyperlink: null,
      image: null,
      style: {},
    });
  });

  it('update applies the given fields, bumps the version and records the actor', () => {
    const topic = child();
    const other = UserId.generate();
    topic.update({ note: 'Remember', markers: ['star-red'], style: { bold: true } }, other, later);
    expect(topic.toSnapshot()).toMatchObject({
      title: 'Child',
      note: 'Remember',
      markers: ['star-red'],
      style: { bold: true },
      version: 2,
      updatedBy: other,
      updatedAt: later,
    });
  });

  it('update replaces the whole style object and can clear nullable fields', () => {
    const topic = child();
    topic.update(
      { style: { bold: true, fill: '#ff0000' }, hyperlink: 'https://example.com' },
      actor,
      later,
    );
    topic.update({ style: { italic: true }, hyperlink: null }, actor, later);
    expect(topic.toSnapshot()).toMatchObject({ style: { italic: true }, hyperlink: null });
  });

  it('changes() tells whether an update would alter anything', () => {
    const topic = child();
    topic.update({ labels: ['a'], style: { bold: true, fill: '#ff0000' } }, actor, later);
    expect(topic.changes({ title: 'Child', labels: ['a'] })).toBe(false);
    expect(topic.changes({ style: { fill: '#ff0000', bold: true } })).toBe(false);
    expect(topic.changes({ style: { bold: true } })).toBe(true);
    expect(topic.changes({ labels: ['b'] })).toBe(true);
    expect(topic.changes({ image: null, hyperlink: null, note: '' })).toBe(false);
    expect(topic.changes({ image: { assetId: CHILD, width: 100 } })).toBe(true);
  });
});
