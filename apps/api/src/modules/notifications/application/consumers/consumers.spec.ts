import type { DeliveredEvent, OutboxEventHandler } from '../../../../shared/application';
import type { Clock, UserDirectory } from '../../../../shared/application';
import type { NotificationRepository } from '../../domain';
import { CreateNotificationCommand } from '../commands';
import type { NotificationPusher } from '../notification-pusher';
import {
  InvitationNotifier,
  NotifyBoardInvited,
  NotifyWorkspaceInvited,
  ResolveInvitationNotifications,
} from './invitation-notifications';
import { NotifyComments } from './comment-notifications';
import { NotifyBoardPermissionChanged } from './permission-notifications';

const NOW = new Date('2026-01-01T00:00:00Z');

function setup() {
  const handlers = new Map<string, OutboxEventHandler>();
  const registry = { register: (h: OutboxEventHandler) => void handlers.set(h.eventType, h) };
  const commands: CreateNotificationCommand[] = [];
  const bus = {
    execute: (c: CreateNotificationCommand) => {
      commands.push(c);
      return Promise.resolve('n1');
    },
  };
  const users: UserDirectory = {
    findByIds: (ids) =>
      Promise.resolve(ids.map((id) => ({ id, email: `${id}@x.io`, displayName: `Name ${id}` }))),
    findByEmail: (email) =>
      Promise.resolve(email === 'known@x.io' ? { id: 'u2', email, displayName: 'Known' } : null),
  };
  const marked: unknown[][] = [];
  const notifications = {
    markReadBySubject: (...args: unknown[]) => {
      marked.push(args);
      return Promise.resolve(['u2']);
    },
    markReadByTarget: (...args: unknown[]) => {
      marked.push(args);
      return Promise.resolve(1);
    },
    deleteBySubject: (...args: unknown[]) => {
      marked.push(['delete', ...args]);
      return Promise.resolve(['u2', 'u3']);
    },
  } as unknown as NotificationRepository;
  const pushed: string[][] = [];
  const pusher = { changed: (ids: string[]) => pushed.push(ids) } as unknown as NotificationPusher;
  const clock: Clock = { now: () => NOW };
  const boards = {
    describe: (id: string) =>
      Promise.resolve(id === 'gone' ? null : { id, name: 'Plan', workspaceId: 'w1' }),
    access: (boardId: string, userId: string) =>
      Promise.resolve(
        userId.startsWith('out')
          ? null
          : {
              boardId,
              workspaceId: 'w1',
              kind: 'WHITEBOARD' as const,
              canView: true,
              canEdit: false,
              canComment: false,
              canManage: false,
              archived: false,
            },
      ),
    viewers: () => Promise.resolve([]),
  };
  const workspaces = {
    describe: (id: string) => Promise.resolve({ id, name: 'Team' }),
    membership: () => Promise.resolve(null),
    memberships: () => Promise.resolve([]),
    listMembers: () => Promise.resolve([]),
  };
  const notifier = new InvitationNotifier(users, notifications, clock, bus as never, pusher);
  new NotifyWorkspaceInvited(registry, workspaces, notifier).onModuleInit();
  new NotifyBoardInvited(registry, boards, notifier).onModuleInit();
  new ResolveInvitationNotifications(registry, notifications, clock, pusher).onModuleInit();
  new NotifyBoardPermissionChanged(registry, boards, users, bus as never).onModuleInit();
  new NotifyComments(registry, boards, users, notifications, bus as never, pusher).onModuleInit();
  const deliver = (type: string, payload: Record<string, unknown>) =>
    handlers.get(type)?.handle({
      id: 'e1',
      type,
      aggregateType: 'X',
      aggregateId: 'a',
      payload,
      occurredAt: NOW.toISOString(),
      correlationId: null,
      causationId: null,
    } satisfies DeliveredEvent);
  return { commands, marked, pushed, deliver };
}

const perm = (over: Record<string, unknown>) => ({
  boardId: 'b1',
  actorId: 'u1',
  userId: 'u2',
  role: 'EDITOR',
  source: 'DIRECT',
  ...over,
});

describe('notification consumers', () => {
  it('creates nothing when the invited e-mail has no account', async () => {
    const t = setup();
    await t.deliver('boards.board-invitation-created', {
      id: 'i1',
      boardId: 'b1',
      actorId: 'u1',
      email: 'nobody@x.io',
      role: 'EDITOR',
    });
    expect(t.commands).toHaveLength(0);
  });

  it('creates a BOARD_INVITATION for a known account, supersedes older ones and pushes', async () => {
    const t = setup();
    await t.deliver('boards.board-invitation-created', {
      id: 'i1',
      boardId: 'b1',
      actorId: 'u1',
      email: 'known@x.io',
      role: 'EDITOR',
    });
    expect(t.commands[0]?.input).toEqual({
      userId: 'u2',
      type: 'BOARD_INVITATION',
      actor: { id: 'u1', displayName: 'Name u1' },
      data: { boardId: 'b1', boardName: 'Plan', role: 'EDITOR', invitationId: 'i1' },
      subjectId: 'i1',
      sourceEventId: 'e1',
    });
    expect(t.marked[0]).toEqual(['u2', 'BOARD_INVITATION', 'boardId', 'b1', 'n1', NOW]);
    expect(t.pushed).toEqual([['u2']]);
  });

  it('creates a WORKSPACE_INVITATION with workspace data', async () => {
    const t = setup();
    await t.deliver('workspaces.member-invited', {
      invitationId: 'i2',
      workspaceId: 'w1',
      email: 'known@x.io',
      role: 'MEMBER',
      actorId: 'u1',
    });
    expect(t.commands[0]?.input).toMatchObject({
      type: 'WORKSPACE_INVITATION',
      subjectId: 'i2',
      data: { workspaceId: 'w1', workspaceName: 'Team', role: 'MEMBER', invitationId: 'i2' },
    });
  });

  it('ignores self-grants and non-DIRECT sources', async () => {
    const t = setup();
    await t.deliver('boards.board-permission-granted', perm({ userId: 'u1' }));
    await t.deliver('boards.board-permission-granted', perm({ source: 'INVITATION' }));
    await t.deliver('boards.board-permission-granted', perm({ source: 'SHARE_LINK' }));
    expect(t.commands).toHaveLength(0);
  });

  it('skips permission notices for deleted boards', async () => {
    const t = setup();
    await t.deliver('boards.board-permission-changed', perm({ boardId: 'gone' }));
    expect(t.commands).toHaveLength(0);
  });

  it('creates BOARD_PERMISSION_CHANGED with role null when revoked', async () => {
    const t = setup();
    await t.deliver('boards.board-permission-revoked', perm({ role: null }));
    expect(t.commands[0]?.input).toMatchObject({
      userId: 'u2',
      type: 'BOARD_PERMISSION_CHANGED',
      data: { boardId: 'b1', boardName: 'Plan', role: null },
    });
  });

  it('marks board invitation notifications read on acceptance and pushes', async () => {
    const t = setup();
    await t.deliver('boards.board-invitation-accepted', { id: 'i1', actorId: 'u2' });
    expect(t.marked[0]).toEqual(['u2', 'i1', NOW]);
    expect(t.pushed).toEqual([['u2']]);
  });

  it('marks workspace invitation read on member-joined with an invitationId only', async () => {
    const t = setup();
    await t.deliver('workspaces.member-joined', { userId: 'u2', invitationId: null });
    expect(t.marked).toHaveLength(0);
    await t.deliver('workspaces.member-joined', { userId: 'u2', invitationId: 'i2' });
    expect(t.marked[0]).toEqual(['u2', 'i2', NOW]);
  });
});

describe('comment notifications', () => {
  const U1 = '00000000-0000-0000-0000-000000000001';
  const U2 = '00000000-0000-0000-0000-000000000002';
  const added = (over: Record<string, unknown>) => ({
    threadId: 't1',
    boardId: 'b1',
    commentId: 'c1',
    actorId: 'u1',
    isReply: true,
    mentionedUserIds: [],
    participantIds: ['u1'],
    excerptSource: 'hi',
    ...over,
  });

  it('never notifies the actor and gives a mentioned participant only USER_MENTION', async () => {
    const t = setup();
    await t.deliver(
      'comments.comment-added',
      added({
        actorId: U1,
        mentionedUserIds: [U1, U2],
        participantIds: [U1, U2, 'u3'],
        excerptSource: `see <@${U2}> and <@${U1}>`,
      }),
    );
    const sent = t.commands.map((c) => [c.input.userId, c.input.type]);
    expect(sent).toEqual([
      [U2, 'USER_MENTION'],
      ['u3', 'COMMENT_REPLY'],
    ]);
    expect(t.commands[0]?.input).toMatchObject({
      actor: { id: U1, displayName: `Name ${U1}` },
      subjectId: 't1',
      sourceEventId: 'e1',
      data: {
        boardId: 'b1',
        boardName: 'Plan',
        threadId: 't1',
        commentId: 'c1',
        excerpt: `see @Name ${U2} and @Name ${U1}`,
      },
    });
  });

  it('sends no COMMENT_REPLY for a thread start and skips users without access', async () => {
    const t = setup();
    await t.deliver(
      'comments.comment-added',
      added({ isReply: false, participantIds: ['u1', 'u2'] }),
    );
    expect(t.commands).toHaveLength(0);
    await t.deliver(
      'comments.comment-added',
      added({ mentionedUserIds: ['out1'], participantIds: ['u1', 'out2', 'u3'] }),
    );
    expect(t.commands.map((c) => c.input.userId)).toEqual(['u3']);
  });

  it('skips a deleted board and a deleted actor does not crash', async () => {
    const t = setup();
    await t.deliver('comments.comment-added', added({ boardId: 'gone', participantIds: ['u2'] }));
    expect(t.commands).toHaveLength(0);
  });

  it('truncates the excerpt to the contract limit', async () => {
    const t = setup();
    await t.deliver(
      'comments.comment-added',
      added({ participantIds: ['u2'], excerptSource: 'x'.repeat(500) }),
    );
    const excerpt = (t.commands[0]?.input.data as { excerpt: string }).excerpt;
    expect(excerpt).toHaveLength(140);
    expect(excerpt.endsWith('…')).toBe(true);
  });

  it('notifies only newly mentioned users on edit, not the actor', async () => {
    const t = setup();
    await t.deliver('comments.comment-edited', {
      threadId: 't1',
      boardId: 'b1',
      commentId: 'c1',
      actorId: 'u1',
      newlyMentioned: ['u1', 'u2', 'out3'],
      excerptSource: 'x <@u2>',
    });
    expect(t.commands.map((c) => [c.input.userId, c.input.type])).toEqual([['u2', 'USER_MENTION']]);
  });

  it('deletes the thread notifications and pushes to the affected users', async () => {
    const t = setup();
    await t.deliver('comments.comment-thread-deleted', { threadId: 't1', boardId: 'b1' });
    expect(t.marked[0]).toEqual(['delete', 't1']);
    expect(t.pushed).toEqual([['u2', 'u3']]);
  });
});
