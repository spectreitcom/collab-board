import { Notification } from './notification';

const make = (): Notification =>
  Notification.create({
    id: 'n1',
    userId: 'u1',
    type: 'USER_MENTION',
    actor: null,
    data: {},
    subjectId: 's1',
    sourceEventId: 'e1',
    now: new Date('2026-01-01T00:00:00Z'),
  });

describe('Notification', () => {
  it('starts unread', () => {
    expect(make().readAt).toBeNull();
  });

  it('markRead sets readAt once and keeps the first time', () => {
    const n = make();
    const first = new Date('2026-01-02T00:00:00Z');
    n.markRead(first);
    n.markRead(new Date('2026-01-03T00:00:00Z'));
    expect(n.readAt).toEqual(first);
  });
});
