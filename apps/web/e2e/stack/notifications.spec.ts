import { expect, test } from '@playwright/test';

import { createBoard, createWorkspace, open, register, uniqueEmail } from './helpers';

/* In-app notifications (spec 17): live delivery, the bell, Accept from the list. */

test('invited user sees the bell and accepts from it', async ({ page, browser }) => {
  await register(page, uniqueEmail('owner'), 'Owner Olga');
  await createWorkspace(page, 'Notify team');
  await createBoard(page, 'Notified plan');
  const boardUrl = page.url();

  // B is signed in and idle on the dashboard: the invitation must arrive without a reload.
  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  const guestEmail = await register(guest, uniqueEmail('guest'), 'Guest Gus');
  await expect(guest.getByTestId('notification-badge')).toHaveCount(0);

  await open(page, `${boardUrl}/settings`);
  const invite = page.getByRole('region', { name: 'Invite by email' });
  await invite.getByLabel('Email').fill(guestEmail);
  await invite.getByLabel('Invitation role').selectOption('EDITOR');
  await invite.getByRole('button', { name: 'Invite' }).click();
  await expect(
    invite.getByRole('list', { name: 'Pending board invitations' }).getByText(guestEmail),
  ).toBeVisible();

  await expect(guest.getByTestId('notification-badge')).toHaveText('1');
  // The live notification also shows a toast.
  await expect(guest.getByTestId('notification-toast')).toContainText('invited you to the board');

  await guest.getByRole('button', { name: /^Notifications/ }).click();
  const item = guest.getByTestId('notification-item');
  await expect(item).toContainText('Owner Olga invited you to the board "Notified plan" as Editor');

  await item.getByRole('button', { name: 'Accept' }).click();
  await expect(guest).toHaveURL(/\/boards\/[^/]+$/);
  await guest.locator('html[data-hydrated="true"]').waitFor();
  await expect(guest.getByRole('heading', { level: 1, name: 'Notified plan' })).toBeVisible();
  await expect(guest.getByTestId('notification-badge')).toHaveCount(0);

  // Read and deleted notifications behave: the item is read and can be removed.
  await guest.getByRole('button', { name: /^Notifications/ }).click();
  await expect(guest.getByTestId('notification-item')).toHaveAttribute('data-read', 'true');
  await guest.getByTestId('notification-item').hover();
  await guest.getByRole('button', { name: 'Delete notification' }).click();
  await expect(guest.getByText("You're all caught up")).toBeVisible();
  await guestContext.close();
});
