import { type Browser, expect, type Page, test } from '@playwright/test';

import { open, register, uniqueEmail } from './helpers';

async function createWorkspace(page: Page, name: string) {
  await page.getByRole('button', { name: 'Create workspace' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New workspace' });
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  return page.url().split('/workspaces/')[1]!;
}

async function createBoard(
  page: Page,
  name: string,
  visibility: 'Everyone in the workspace' | 'Only me' = 'Everyone in the workspace',
) {
  await page.getByRole('button', { name: 'New board' }).click();
  const dialog = page.getByRole('dialog', { name: 'New board' });
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByLabel('Who can see it').selectOption({ label: visibility });
  await dialog.getByRole('button', { name: 'Create board' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  return page.url().split('/boards/')[1]!;
}

async function newUser(browser: Browser, name: string) {
  const page = await (await browser.newContext()).newPage();
  const email = await register(page, uniqueEmail(name.toLowerCase()), name);
  return { page, email };
}

test('creates a workspace and boards, edits, favorites and finds them', async ({ page }) => {
  await register(page, uniqueEmail('owner'), 'Owner');
  await expect(page.getByRole('heading', { name: 'Create your first workspace' })).toBeVisible();

  const workspaceId = await createWorkspace(page, 'Product');
  const boardId = await createBoard(page, 'Roadmap');

  // Rename with optimistic concurrency.
  await page.getByLabel('Name', { exact: true }).fill('Roadmap 2027');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Roadmap 2027' })).toBeVisible();

  await page.getByRole('button', { name: 'Add Roadmap 2027 to favorites' }).click();
  await expect(
    page.getByRole('button', { name: 'Remove Roadmap 2027 from favorites' }),
  ).toBeVisible();

  await open(page, '/dashboard');
  await expect(
    page.getByRole('list', { name: 'Favorite boards' }).getByRole('link', { name: 'Roadmap 2027' }),
  ).toBeVisible();
  await expect(
    page.getByRole('list', { name: 'Recent boards' }).getByRole('link', { name: 'Roadmap 2027' }),
  ).toBeVisible();

  await page.getByRole('searchbox', { name: 'Search boards' }).fill('2027');
  await expect(page.getByRole('list', { name: 'Search results' }).getByRole('link')).toHaveText([
    'Roadmap 2027',
  ]);

  // Workspace page is server-rendered with the user's data (cookies forwarded during SSR).
  const html = await (await page.request.get(`/workspaces/${workspaceId}`)).text();
  expect(html).toContain('Roadmap 2027');
  expect(boardId).toBeTruthy();
});

test('archives and restores a board (read-only while archived)', async ({ page }) => {
  await register(page, uniqueEmail('archiver'), 'Archiver');
  await createWorkspace(page, 'Ops');
  await createBoard(page, 'Old plan');

  await page.getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByText('Archived (read-only)')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeVisible();
});

test('invites a member who joins and gets view-only access to workspace boards', async ({
  page,
  browser,
}) => {
  await register(page, uniqueEmail('lead'), 'Lead');
  const workspaceId = await createWorkspace(page, 'Design team');
  await createBoard(page, 'Shared board');
  await open(page, `/workspaces/${workspaceId}`);
  await createBoard(page, 'Private notes', 'Only me');

  const member = await newUser(browser, 'Member');

  await open(page, `/workspaces/${workspaceId}/members`);
  await page.getByLabel('Email').fill(member.email);
  await page.getByRole('button', { name: 'Create invite link' }).click();
  const link = await page.getByRole('textbox', { name: 'Invitation link' }).inputValue();
  expect(link).toMatch(/\/invitations\/[A-Za-z0-9_-]{43}$/);
  await expect(page.getByRole('list', { name: 'Pending invitations' })).toContainText(member.email);

  await open(member.page, new URL(link).pathname);
  await member.page.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(member.page.getByRole('heading', { level: 1, name: 'Design team' })).toBeVisible();

  const boards = member.page.getByRole('list', { name: 'Boards' });
  await expect(boards.getByRole('link')).toHaveText(['Shared board']);
  await boards.getByRole('link', { name: 'Shared board' }).click();
  await expect(member.page.getByText(/Viewer · Visible to the workspace/)).toBeVisible();
  await expect(member.page.getByRole('button', { name: 'Archive' })).toHaveCount(0);
  await expect(member.page.getByRole('button', { name: 'Save changes' })).toHaveCount(0);

  await open(page, `/workspaces/${workspaceId}/members`);
  await expect(page.getByRole('list', { name: 'Workspace members' })).toContainText('Member');
  await member.page.context().close();
});

test('reports a version conflict when two tabs edit the same board', async ({ page, context }) => {
  await register(page, uniqueEmail('editor'), 'Editor');
  await createWorkspace(page, 'Conflicts');
  const boardId = await createBoard(page, 'Contested');

  const other = await context.newPage();
  await open(other, `/boards/${boardId}`);
  // Tab B has unsaved edits while tab A saves.
  await other.getByLabel('Name', { exact: true }).fill('From tab B');

  await page.bringToFront();
  await page.getByLabel('Name', { exact: true }).fill('From tab A');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'From tab A' })).toBeVisible();

  await other.bringToFront();
  // Fresh data may arrive on focus, but the user's unsaved input is kept…
  await expect(other.getByLabel('Name', { exact: true })).toHaveValue('From tab B');
  await other.getByRole('button', { name: 'Save changes' }).click();
  // …and the stale save is rejected instead of overwriting tab A's change.
  await expect(other.getByRole('alert')).toContainText('Someone else changed this board');
  await other.getByRole('button', { name: 'Discard my changes and load latest' }).click();
  await expect(other.getByLabel('Name', { exact: true })).toHaveValue('From tab A');
});

test('deletes a workspace after typing its name; its boards disappear', async ({ page }) => {
  await register(page, uniqueEmail('cleaner'), 'Cleaner');
  const workspaceId = await createWorkspace(page, 'Temporary');
  const boardId = await createBoard(page, 'Short-lived');

  await open(page, `/workspaces/${workspaceId}/settings`);
  const remove = page.getByRole('button', { name: 'Delete workspace' });
  await expect(remove).toBeDisabled();
  await page.getByLabel('Type Temporary to confirm').fill('Temporary');
  await remove.click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await open(page, `/boards/${boardId}`);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});
