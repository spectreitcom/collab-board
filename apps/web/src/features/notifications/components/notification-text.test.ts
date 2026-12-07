import type { Notification } from '@board/contracts';
import { describe, expect, it } from 'vitest';

import { notificationText } from './notification-text';

const base = {
  id: 'n1',
  read: false,
  createdAt: '2026-12-07T10:00:00.000Z',
  actor: { id: 'u1', displayName: 'Ada' },
};
const comment = {
  boardId: 'b1',
  boardName: 'Roadmap',
  threadId: 't1',
  commentId: 'c1',
  excerpt: 'Hi',
};

describe('notificationText', () => {
  it('describes a workspace invitation', () => {
    const n: Notification = {
      ...base,
      type: 'WORKSPACE_INVITATION',
      data: { workspaceId: 'w1', workspaceName: 'Acme', invitationId: 'i1', role: 'ADMIN' },
    };
    expect(notificationText(n)).toBe('Ada invited you to the workspace "Acme" as Admin');
  });

  it('describes a board invitation', () => {
    const n: Notification = {
      ...base,
      type: 'BOARD_INVITATION',
      data: { boardId: 'b1', boardName: 'Roadmap', invitationId: 'i1', role: 'EDITOR' },
    };
    expect(notificationText(n)).toBe('Ada invited you to the board "Roadmap" as Editor');
  });

  it('describes a permission change with a role and picks a / an', () => {
    const change = (role: 'EDITOR' | 'VIEWER' | 'COMMENTER' | null): Notification => ({
      ...base,
      type: 'BOARD_PERMISSION_CHANGED',
      data: { boardId: 'b1', boardName: 'Roadmap', role },
    });
    expect(notificationText(change('EDITOR'))).toBe('You are now an Editor on "Roadmap"');
    expect(notificationText(change('VIEWER'))).toBe('You are now a Viewer on "Roadmap"');
    expect(notificationText(change('COMMENTER'))).toBe('You are now a Commenter on "Roadmap"');
  });

  it('describes a removed role', () => {
    const n: Notification = {
      ...base,
      type: 'BOARD_PERMISSION_CHANGED',
      data: { boardId: 'b1', boardName: 'Roadmap', role: null },
    };
    expect(notificationText(n)).toBe('Your role on "Roadmap" was removed');
  });

  it('describes a mention and a reply', () => {
    expect(
      notificationText({
        ...base,
        type: 'USER_MENTION',
        data: { ...comment, excerpt: '@you look' },
      }),
    ).toBe('Ada mentioned you on "Roadmap": @you look');
    expect(notificationText({ ...base, type: 'COMMENT_REPLY', data: comment })).toBe(
      'Ada replied on "Roadmap": Hi',
    );
  });

  it('falls back to Someone without an actor', () => {
    const n: Notification = { ...base, actor: null, type: 'COMMENT_REPLY', data: comment };
    expect(notificationText(n)).toBe('Someone replied on "Roadmap": Hi');
  });
});
