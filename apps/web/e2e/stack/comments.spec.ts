import { randomUUID } from 'node:crypto';

import { expect, test } from '@playwright/test';

import { createBoard, createWorkspace, open, register, uniqueEmail } from './helpers';

/* Comment threads on whiteboards (spec 8.3): mentions notify, the notification opens the thread, replies are live. */

test('comment with mention notifies and opens the thread', async ({ page, browser }) => {
  await register(page, uniqueEmail('author'), 'Author Ann');
  const workspaceId = await createWorkspace(page, 'Comment team');
  await createBoard(page, 'Reviewed plan');
  const boardUrl = page.url();

  // B joins the workspace and gets the Commenter role on the board.
  const reviewerContext = await browser.newContext();
  const reviewer = await reviewerContext.newPage();
  const reviewerEmail = await register(reviewer, uniqueEmail('bea'), 'Bea');
  await open(page, `/workspaces/${workspaceId}/members`);
  await page.getByLabel('Email').fill(reviewerEmail);
  await page.getByRole('button', { name: 'Create invite link' }).click();
  const link = await page.getByRole('textbox', { name: 'Invitation link' }).inputValue();
  await open(reviewer, new URL(link).pathname);
  await reviewer.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(reviewer.getByRole('heading', { level: 1, name: 'Comment team' })).toBeVisible();

  await open(page, `${boardUrl}/settings`);
  const sharing = page.getByRole('region', { name: 'Sharing' });
  await sharing.getByLabel('Person').selectOption({ label: `Bea (${reviewerEmail})` });
  await sharing.getByLabel('Board role').selectOption('COMMENTER');
  await sharing.getByRole('button', { name: 'Give access' }).click();
  await expect(
    sharing.getByRole('list', { name: 'People with access' }).getByLabel('Board role of Bea'),
  ).toHaveValue('COMMENTER');
  // B waits on the dashboard: the notification must arrive without a reload. The role change notified B too;
  // B reads it so the bell counts only the mention.
  await open(reviewer, '/dashboard');
  await expect(reviewer.getByTestId('notification-badge')).toHaveText('1');
  await reviewer.getByRole('button', { name: /^Notifications/ }).click();
  await reviewer.getByRole('button', { name: 'Mark all as read' }).click();
  await expect(reviewer.getByTestId('notification-badge')).toHaveCount(0);
  await reviewer.keyboard.press('Escape');

  // A adds a sticky note and comments on it, mentioning B.
  await open(page, boardUrl);
  const canvas = page.getByTestId('board-canvas');
  await expect(canvas.locator('canvas').first()).toBeVisible();
  const box = (await canvas.boundingBox())!;
  await page.keyboard.press('n');
  await page.mouse.click(box.x + 300, box.y + 300);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');

  await page.keyboard.press('c');
  await page.mouse.click(box.x + 320, box.y + 320);
  const composer = page.getByRole('dialog', { name: 'New comment' });
  const input = composer.getByRole('combobox', { name: 'Comment' });
  await input.pressSequentially('Check this @Bea');
  await composer.getByRole('option', { name: /Bea/ }).click();
  await input.press('Enter');
  await expect(composer).toHaveCount(0);
  const pin = page.locator('[data-testid^="comment-pin-"]');
  await expect(pin).toHaveCount(1);
  // A keeps the thread open to see the reply arrive.
  await pin.click();
  const authorPopover = page.getByTestId('thread-popover');
  await expect(authorPopover).toContainText('Check this @Bea');

  // B's bell shows the mention; the item opens the board with the thread.
  await expect(reviewer.getByTestId('notification-badge')).toHaveText('1');
  await reviewer.getByRole('button', { name: /^Notifications/ }).click();
  await reviewer
    .getByTestId('notification-item')
    .getByRole('button', { name: /mentioned you/ })
    .click();
  await expect(reviewer).toHaveURL(/\/boards\/[^/?]+$/);
  await reviewer.locator('html[data-hydrated="true"]').waitFor();
  const popover = reviewer.getByTestId('thread-popover');
  await expect(popover).toContainText('Check this @Bea');
  // Opening the thread marks the mention as read.
  await expect(reviewer.getByTestId('notification-badge')).toHaveCount(0);

  // B replies; A sees it in the open popover without a reload.
  const reply = popover.getByRole('combobox', { name: 'Reply' });
  await reply.fill('Done');
  await reply.press('Enter');
  await expect(popover).toContainText('Done');
  await expect(authorPopover).toContainText('Done');
  await reviewerContext.close();
});

test('stale thread link shows a toast', async ({ page }) => {
  await register(page, uniqueEmail('stale'), 'Stale Sam');
  await createWorkspace(page, 'Stale team');
  await createBoard(page, 'Stale plan');
  const boardUrl = page.url();

  await open(page, `${boardUrl}?thread=${randomUUID()}`);
  await expect(page.getByTestId('comments-notice')).toHaveText(
    'This comment thread no longer exists',
  );
  // The link is handled once: the parameter is removed without a new history entry.
  await expect(page).toHaveURL(boardUrl);
});
