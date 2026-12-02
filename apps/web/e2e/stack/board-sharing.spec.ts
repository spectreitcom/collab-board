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

/* Board invitations and share links (spec 12, ADR-018): people outside the workspace join as guests. */

test('an outsider invited by email accepts and edits the board as a workspace guest', async ({
  page,
  browser,
}) => {
  await register(page, uniqueEmail('inviter'), 'Inviter');
  await createWorkspace(page, 'Invite team');
  await createBoard(page, 'Invited plan');
  const boardUrl = page.url();

  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  const guestEmail = await register(guest, uniqueEmail('gus'), 'Gus');

  await open(page, `${boardUrl}/settings`);
  const invite = page.getByRole('region', { name: 'Invite by email' });
  await invite.getByLabel('Email').fill(guestEmail);
  await invite.getByLabel('Invitation role').selectOption('EDITOR');
  await invite.getByRole('button', { name: 'Invite' }).click();
  const link = await invite.getByRole('textbox', { name: 'Board invitation link' }).inputValue();
  await expect(
    invite.getByRole('list', { name: 'Pending board invitations' }).getByText(guestEmail),
  ).toBeVisible();

  await open(guest, new URL(link).pathname);
  await guest.getByRole('button', { name: 'Accept invitation' }).click();
  await guest.waitForURL(boardUrl);
  await expect(guest.getByRole('button', { name: 'Sticky note' })).toBeVisible();

  await page.reload();
  await expect(
    page.getByRole('list', { name: 'People with access' }).getByLabel('Board role of Gus'),
  ).toHaveValue('EDITOR');
  await expect(page.getByRole('list', { name: 'Pending board invitations' })).toHaveCount(0);
  await guestContext.close();
});

test('a share link lets signed-in people join with its role until it is revoked', async ({
  page,
  browser,
}) => {
  await register(page, uniqueEmail('linker'), 'Linker');
  await createWorkspace(page, 'Link team');
  await createBoard(page, 'Linked plan');
  const boardUrl = page.url();

  await open(page, `${boardUrl}/settings`);
  const links = page.getByRole('region', { name: 'Share links' });
  await links.getByRole('button', { name: 'Turn on link sharing' }).click();
  await expect(links.getByRole('button', { name: 'Turn on link sharing' })).toHaveCount(0);
  await links.getByLabel('Link role').selectOption('COMMENTER');
  await links.getByLabel('Expires').selectOption('7');
  await links.getByRole('button', { name: 'Create link' }).click();
  const shareUrl = await links.getByRole('textbox', { name: 'Share link' }).inputValue();
  await expect(links.getByRole('list', { name: 'Active share links' })).toContainText(
    'Commenter link',
  );

  const visitorContext = await browser.newContext();
  const visitor = await visitorContext.newPage();
  await register(visitor, uniqueEmail('vera'), 'Vera');
  await open(visitor, new URL(shareUrl).pathname);
  await expect(visitor.getByRole('heading', { level: 1, name: 'Linked plan' })).toBeVisible();
  await visitor.getByRole('button', { name: 'Join board' }).click();
  await visitor.waitForURL(boardUrl);
  // Commenters cannot edit elements.
  await expect(visitor.getByText('View only')).toBeVisible();

  await links.getByRole('button', { name: 'Revoke Commenter link' }).click();
  await expect(links.getByRole('list', { name: 'Active share links' })).toHaveCount(0);

  const lateContext = await browser.newContext();
  const late = await lateContext.newPage();
  await register(late, uniqueEmail('lou'), 'Lou');
  await open(late, new URL(shareUrl).pathname);
  await expect(late.getByRole('alert')).toHaveText('This link is invalid or has expired.');
  await visitorContext.close();
  await lateContext.close();
});
