import { expect, test } from '@playwright/test';

import { createBoard, createWorkspace, open, register, uniqueEmail } from './helpers';

/* Board permissions (spec 12): explicit roles for workspace members, applied to open editors in real time. */

test('a member given the Editor role edits the board; demoted, the open editor becomes read-only', async ({
  page,
  browser,
}) => {
  await register(page, uniqueEmail('sharer'), 'Sharer');
  const workspaceId = await createWorkspace(page, 'Sharing team');
  await createBoard(page, 'Team plan');
  const boardUrl = page.url();

  const memberContext = await browser.newContext();
  const member = await memberContext.newPage();
  const memberEmail = await register(member, uniqueEmail('mira'), 'Mira');
  await open(page, `/workspaces/${workspaceId}/members`);
  await page.getByLabel('Email').fill(memberEmail);
  await page.getByRole('button', { name: 'Create invite link' }).click();
  const link = await page.getByRole('textbox', { name: 'Invitation link' }).inputValue();
  await open(member, new URL(link).pathname);
  await member.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(member.getByRole('heading', { level: 1, name: 'Sharing team' })).toBeVisible();

  // Workspace members can only view by default.
  await open(member, boardUrl);
  await expect(member.getByText('View only')).toBeVisible();
  await expect(member.getByRole('button', { name: 'Sticky note' })).toHaveCount(0);

  // The owner gives Mira the Editor role in the board settings.
  await open(page, `${boardUrl}/settings`);
  const sharing = page.getByRole('region', { name: 'Sharing' });
  await sharing.getByLabel('Person').selectOption({ label: `Mira (${memberEmail})` });
  await sharing.getByLabel('Board role').selectOption('EDITOR');
  await sharing.getByRole('button', { name: 'Give access' }).click();
  const people = sharing.getByRole('list', { name: 'People with access' });
  await expect(people.getByRole('listitem')).toHaveCount(2);
  await expect(people.getByLabel('Board role of Mira')).toHaveValue('EDITOR');

  // Mira's open editor learns about it (outbox → WebSocket) and allows editing.
  await expect(member.getByRole('button', { name: 'Sticky note' })).toBeVisible({
    timeout: 15_000,
  });
  const canvas = member.getByTestId('board-canvas');
  const box = (await canvas.boundingBox())!;
  await member.keyboard.press('n');
  await member.mouse.click(box.x + 300, box.y + 300);
  await member.keyboard.press('Escape');
  await expect(member.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');

  // Demoted to Viewer: the open editor becomes read-only again.
  await people.getByLabel('Board role of Mira').selectOption('VIEWER');
  await expect(member.getByRole('button', { name: 'Sticky note' })).toHaveCount(0, {
    timeout: 15_000,
  });
  await expect(member.getByText('View only')).toBeVisible();

  // Removing the explicit role leaves the workspace default (view).
  await people.getByRole('button', { name: 'Remove access of Mira' }).click();
  await expect(people.getByRole('listitem')).toHaveCount(1);
  await memberContext.close();
});
