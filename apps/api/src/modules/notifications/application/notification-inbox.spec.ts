import type { Clock, TransactionManager } from '../../../shared/application';
import type { NotificationRepository } from '../domain';
import { NotificationInboxService } from './notification-inbox';
import type { NotificationPusher } from './notification-pusher';

describe('NotificationInboxService', () => {
  function setup(changedUsers: string[]) {
    const calls: unknown[][] = [];
    const pushed: string[][] = [];
    const repo = {
      markReadBySubject: (...args: unknown[]) => {
        calls.push(args);
        return Promise.resolve(changedUsers);
      },
    } as unknown as NotificationRepository;
    const tx: TransactionManager = { run: (work) => work(), afterCommit: () => undefined };
    const clock: Clock = { now: () => new Date('2026-01-01T00:00:00Z') };
    const pusher = {
      changed: (ids: string[]) => pushed.push(ids),
    } as unknown as NotificationPusher;
    return { calls, pushed, inbox: new NotificationInboxService(repo, tx, clock, pusher) };
  }

  it('marks the subject read for the user and pushes the new count when something changed', async () => {
    const s = setup(['u1']);
    await s.inbox.markSubjectRead('u1', 't1');
    expect(s.calls).toEqual([['u1', 't1', new Date('2026-01-01T00:00:00Z')]]);
    expect(s.pushed).toEqual([['u1']]);
  });

  it('pushes nothing when there was nothing unread', async () => {
    const s = setup([]);
    await s.inbox.markSubjectRead('u1', 't1');
    expect(s.pushed).toEqual([]);
  });
});
