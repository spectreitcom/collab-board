import { toIntegrationEvent } from '../../../shared/application/outbox';
import { CommentThread } from './comment-thread';
import {
  CommentAdded,
  CommentThreadDeleted,
  CommentThreadResolved,
  CommentThreadReopened,
} from './comment.events';
import {
  CommentDeleteForbiddenException,
  CommentEditForbiddenException,
  CommentNotFoundException,
  InvalidCommentBodyException,
} from './comment.exceptions';

const now = new Date('2026-12-07T10:00:00Z');
const later = new Date('2026-12-07T11:00:00Z');
const author = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const replier = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const mentioned = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const manager = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

function thread(mentionIds: string[] = []): CommentThread {
  return CommentThread.create({
    id: 't1',
    boardId: 'b1',
    elementId: null,
    x: 1,
    y: 2,
    authorId: author,
    commentId: 'c1',
    body: '  hello  ',
    mentionIds,
    now,
  });
}

describe('CommentThread', () => {
  it('creates an open thread with a trimmed first comment and raises events', () => {
    const t = thread([mentioned]);
    expect(t.status).toBe('OPEN');
    expect(t.comments[0]?.body).toBe('hello');
    const events = t.pullDomainEvents();
    expect(events.map((e) => e.eventName)).toEqual([
      'comments.comment-thread-created',
      'comments.comment-added',
    ]);
    const added = events[1] as CommentAdded;
    expect(added.isReply).toBe(false);
    expect(added.mentionedUserIds).toEqual([mentioned]);
    expect(added.participantIds).toEqual([author]);
    expect(added.excerptSource).toBe('hello');
    expect(toIntegrationEvent(added).payload).toMatchObject({ threadId: 't1', boardId: 'b1' });
  });

  it('validates the body', () => {
    expect(() =>
      CommentThread.create({
        id: 't',
        boardId: 'b',
        elementId: null,
        x: 0,
        y: 0,
        authorId: author,
        commentId: 'c',
        body: '   ',
        mentionIds: [],
        now,
      }),
    ).toThrow(InvalidCommentBodyException);
    const t = thread();
    expect(() => t.reply('c2', replier, 'a'.repeat(5001), [], now)).toThrow(
      InvalidCommentBodyException,
    );
    expect(() => t.reply('c2', replier, 'a'.repeat(5000), [], now)).not.toThrow();
  });

  it('reply raises a reply event with participants', () => {
    const t = thread();
    t.pullDomainEvents();
    t.reply('c2', replier, 'ok', [], later);
    const [added] = t.pullDomainEvents() as CommentAdded[];
    expect(added?.isReply).toBe(true);
    expect(added?.participantIds).toEqual([author, replier]);
  });

  it('only the author may edit', () => {
    const t = thread();
    expect(() => t.editComment('c1', replier, 'x', [], later)).toThrow(
      CommentEditForbiddenException,
    );
    expect(() => t.editComment('c1', manager, 'x', [], later)).toThrow(
      CommentEditForbiddenException,
    );
  });

  it('cannot edit a deleted comment', () => {
    const t = thread();
    t.reply('c2', replier, 'r', [], now);
    t.deleteComment('c1', author, false, later);
    expect(() => t.editComment('c1', author, 'x', [], later)).toThrow(CommentNotFoundException);
  });

  it('edit reports only newly mentioned ids', () => {
    const t = thread([mentioned]);
    const result = t.editComment('c1', author, 'edited', [mentioned, replier], later);
    expect(result.newlyMentioned).toEqual([replier]);
    expect(t.comments[0]?.editedAt).toEqual(later);
    expect(t.comments[0]?.mentionIds).toEqual([mentioned, replier]);
  });

  it('a manager can delete another user comment; a stranger cannot', () => {
    const t = thread();
    t.reply('c2', replier, 'r', [], now);
    expect(() => t.deleteComment('c2', manager, false, later)).toThrow(
      CommentDeleteForbiddenException,
    );
    expect(t.deleteComment('c2', manager, true, later)).toBe('comment-deleted');
    expect(t.comments[1]?.isDeleted).toBe(true);
    expect(t.comments[1]?.body).toBe('');
  });

  it('deleting the first comment without replies deletes the thread', () => {
    const t = thread();
    t.pullDomainEvents();
    expect(t.deleteComment('c1', author, false, later)).toBe('thread-deleted');
    const [event] = t.pullDomainEvents();
    expect(event).toBeInstanceOf(CommentThreadDeleted);
  });

  it('deleting the first comment with replies keeps the thread', () => {
    const t = thread();
    t.reply('c2', replier, 'r', [], now);
    t.pullDomainEvents();
    expect(t.deleteComment('c1', author, false, later)).toBe('comment-deleted');
    expect(t.comments).toHaveLength(2);
    expect(t.pullDomainEvents()).toEqual([]);
  });

  it('deleting the last live comment of a thread with a deleted first comment deletes the thread', () => {
    const t = thread();
    t.reply('c2', replier, 'r', [], now);
    t.deleteComment('c1', author, false, later);
    expect(t.deleteComment('c2', replier, false, later)).toBe('thread-deleted');
  });

  it('participants exclude deleted authors but keep the creator', () => {
    const t = thread();
    t.reply('c2', replier, 'r', [], now);
    t.reply('c3', mentioned, 'r', [], now);
    t.deleteComment('c2', replier, false, later);
    t.deleteComment('c1', author, false, later);
    expect(t.participants()).toEqual([author, mentioned]);
  });

  it('resolve and reopen are idempotent', () => {
    const t = thread();
    t.pullDomainEvents();
    t.resolve(author, later);
    t.resolve(replier, later);
    expect(t.status).toBe('RESOLVED');
    expect(t.resolvedBy).toBe(author);
    expect(t.pullDomainEvents().filter((e) => e instanceof CommentThreadResolved)).toHaveLength(1);
    t.reopen(later);
    t.reopen(later);
    expect(t.status).toBe('OPEN');
    expect(t.resolvedAt).toBeNull();
    expect(t.pullDomainEvents().filter((e) => e instanceof CommentThreadReopened)).toHaveLength(1);
    t.reopen(later);
    expect(t.pullDomainEvents()).toEqual([]);
  });

  it('detach and reattach set and clear the detached position', () => {
    const t = thread();
    t.detach(5, 6);
    expect([t.detachedX, t.detachedY]).toEqual([5, 6]);
    t.reattach();
    expect([t.detachedX, t.detachedY]).toEqual([null, null]);
  });
});
