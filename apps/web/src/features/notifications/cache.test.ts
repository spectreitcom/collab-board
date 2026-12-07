import type { Notification } from '@board/contracts';
import { QueryClient, type InfiniteData } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import { applyChanged, applyCreated, applyLocalRead, applyLocalReadAll } from './cache';
import { notificationKeys } from './queries';

type Data = InfiniteData<{ items: Notification[]; nextCursor: string | null }, string | undefined>;

const make = (id: string, read = false): Notification => ({
  id,
  read,
  createdAt: '2026-12-07T10:00:00.000Z',
  actor: null,
  type: 'BOARD_PERMISSION_CHANGED',
  data: { boardId: 'b', boardName: 'Board', role: 'EDITOR' },
});

function setup(items: Notification[] = [make('n1')]) {
  const qc = new QueryClient();
  qc.setQueryData<Data>(notificationKeys.list(false), {
    pages: [{ items, nextCursor: null }],
    pageParams: [undefined],
  });
  qc.setQueryData(notificationKeys.unreadCount(), { count: 1 });
  const ids = () =>
    qc.getQueryData<Data>(notificationKeys.list(false))?.pages[0]?.items.map((n) => n.id);
  return { qc, ids };
}

describe('notification cache', () => {
  it('applyCreated prepends once and sets the count', () => {
    const { qc, ids } = setup();
    const payload = { notification: make('n2'), unreadCount: 2 };
    applyCreated(qc, payload);
    applyCreated(qc, payload);
    expect(ids()).toEqual(['n2', 'n1']);
    expect(qc.getQueryData(notificationKeys.unreadCount())).toEqual({ count: 2 });
  });

  it('applyChanged sets the count and invalidates lists', () => {
    const { qc } = setup();
    applyChanged(qc, { unreadCount: 3 });
    expect(qc.getQueryData(notificationKeys.unreadCount())).toEqual({ count: 3 });
    expect(qc.getQueryState(notificationKeys.list(false))?.isInvalidated).toBe(true);
  });

  it('applyLocalRead flips read and lowers the count', () => {
    const { qc } = setup();
    applyLocalRead(qc, 'n1');
    expect(qc.getQueryData<Data>(notificationKeys.list(false))?.pages[0]?.items[0]?.read).toBe(
      true,
    );
    expect(qc.getQueryData(notificationKeys.unreadCount())).toEqual({ count: 0 });
  });

  it('applyLocalReadAll marks everything read and zeroes the count', () => {
    const { qc } = setup([make('n1'), make('n2')]);
    applyLocalReadAll(qc);
    expect(
      qc.getQueryData<Data>(notificationKeys.list(false))?.pages[0]?.items.every((n) => n.read),
    ).toBe(true);
    expect(qc.getQueryData(notificationKeys.unreadCount())).toEqual({ count: 0 });
  });
});

describe('applyCreated with several pages', () => {
  it('does not add a notification already on page 2', () => {
    const qc = new QueryClient();
    qc.setQueryData<Data>(notificationKeys.list(false), {
      pages: [
        { items: [make('n1')], nextCursor: 'n1' },
        { items: [make('n2')], nextCursor: null },
      ],
      pageParams: [undefined, 'n1'],
    });
    applyCreated(qc, { notification: make('n2'), unreadCount: 2 });
    const pages = qc.getQueryData<Data>(notificationKeys.list(false))?.pages;
    expect(pages?.map((p) => p.items.map((n) => n.id))).toEqual([['n1'], ['n2']]);
  });
});
