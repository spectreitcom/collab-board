import { ApiError } from '@board/api-client';
import type { Notification } from '@board/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { boardKeys } from '~/features/boards/queries';
import { workspaceKeys } from '~/features/workspaces/queries';

const api = vi.hoisted(() => ({
  notifications: {
    list: vi.fn(),
    unreadCount: vi.fn(),
    markRead: vi.fn(),
    markAllRead: vi.fn(),
    remove: vi.fn(),
  },
  boardAccept: vi.fn(),
  workspaceAccept: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock('~/services/api-client', () => ({
  notificationsApi: api.notifications,
  boardsApi: { acceptInvitationById: api.boardAccept },
  workspacesApi: { acceptInvitationById: api.workspaceAccept },
}));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => api.navigate }));

import { NotificationBell } from './notification-bell';

const invitation: Notification = {
  id: 'n1',
  read: false,
  createdAt: new Date().toISOString(),
  actor: { id: 'u1', displayName: 'Ada' },
  type: 'BOARD_INVITATION',
  data: { boardId: 'b1', boardName: 'Roadmap', invitationId: 'i1', role: 'EDITOR' },
};

let qc: QueryClient;
function renderBell(count: number, items: Notification[] = [invitation]) {
  api.notifications.unreadCount.mockResolvedValue({ count });
  api.notifications.list.mockResolvedValue({ items, nextCursor: null });
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NotificationBell />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.notifications.markRead.mockResolvedValue(undefined);
  api.navigate.mockResolvedValue(undefined);
});
afterEach(cleanup);

describe('NotificationBell', () => {
  it('shows the unread count in the badge and the label, and caps it at 99+', async () => {
    renderBell(100);
    expect((await screen.findByTestId('notification-badge')).textContent).toBe('99+');
    expect(screen.getByRole('button', { name: 'Notifications, 100 unread' })).toBeTruthy();
  });

  it('shows the exact count up to 99', async () => {
    renderBell(7);
    expect((await screen.findByTestId('notification-badge')).textContent).toBe('7');
  });

  it('hides the badge at zero', async () => {
    renderBell(0);
    await waitFor(() => expect(api.notifications.unreadCount).toHaveBeenCalled());
    expect(screen.queryByTestId('notification-badge')).toBeNull();
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeTruthy();
  });

  it('shows the API error inline when Accept fails and marks the item read', async () => {
    api.boardAccept.mockRejectedValue(
      new ApiError(422, 'VALIDATION_FAILED', 'x', [], undefined, 'BOARD_INVITATION_EXPIRED'),
    );
    renderBell(1);
    fireEvent.click(await screen.findByRole('button', { name: /^Notifications/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Accept' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'This invitation has expired. Ask for a new one.',
    );
    await waitFor(() => expect(api.notifications.markRead).toHaveBeenCalledWith('n1'));
    expect(api.navigate).not.toHaveBeenCalled();
  });

  it('keeps the item unread when Accept fails for a transient reason', async () => {
    api.boardAccept.mockRejectedValue(new ApiError(500, 'INTERNAL_ERROR', 'boom', []));
    renderBell(1);
    fireEvent.click(await screen.findByRole('button', { name: /^Notifications/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Accept' }));
    await screen.findByRole('alert');
    expect(api.notifications.markRead).not.toHaveBeenCalled();
  });

  it('invalidates board and workspace queries before navigating after a successful Accept', async () => {
    api.boardAccept.mockResolvedValue({ boardId: 'b1' });
    renderBell(1);
    const spy = vi.spyOn(qc, 'invalidateQueries');
    fireEvent.click(await screen.findByRole('button', { name: /^Notifications/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(api.navigate).toHaveBeenCalled());
    const keys = spy.mock.calls.map(([filters]) => filters?.queryKey);
    expect(keys).toContainEqual(boardKeys.all);
    expect(keys).toContainEqual(workspaceKeys.all);
    expect(api.navigate).toHaveBeenCalledWith({
      to: '/boards/$boardId',
      params: { boardId: 'b1' },
    });
  });
});
