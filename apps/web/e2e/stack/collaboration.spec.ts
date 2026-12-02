import { type Browser, expect, type Page, test } from '@playwright/test';

import {
  controllableNetwork,
  createBoard,
  createWorkspace,
  open,
  register,
  uniqueEmail,
} from './helpers';

/*
 * Collaboration scenarios (spec 32) with independent browser contexts: real-time operations, independent and
 * conflicting edits, disconnect + recovery of missed operations, convergence, and access revoked during a session.
 */

const items = (page: Page) =>
  page.getByRole('list', { name: 'Board elements' }).getByRole('listitem');

async function geometries(page: Page) {
  return items(page).evaluateAll((list) =>
    list.map((item) => {
      const d = (item as HTMLElement).dataset;
      return {
        type: d.type,
        x: Number(d.x),
        y: Number(d.y),
        w: Number(d.width),
        h: Number(d.height),
      };
    }),
  );
}

async function canvasPoint(page: Page) {
  const canvas = page.getByTestId('board-canvas');
  await expect(canvas.locator('canvas').first()).toBeVisible();
  const box = (await canvas.boundingBox())!;
  return (x: number, y: number) => ({ x: box.x + x, y: box.y + y });
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}

const live = (page: Page) =>
  expect(page.getByTestId('connection-status')).toHaveAttribute('data-state', 'live');
const saved = (page: Page) =>
  expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');

/** A second user in an independent browser context whose network can be cut and restored. */
async function collaborator(browser: Browser, name: string) {
  const context = await browser.newContext();
  const network = await controllableNetwork(context);
  const page = await context.newPage();
  const email = await register(page, uniqueEmail(name.toLowerCase()), name);
  return { context, page, email, ...network };
}

/** Alice owns a workspace board; Bob is a workspace admin (can edit workspace boards). Both open the board. */
async function setup(page: Page, browser: Browser) {
  await register(page, uniqueEmail('alice'), 'Alice');
  const workspaceId = await createWorkspace(page, 'Together');
  await createBoard(page, 'Live board');
  const boardUrl = page.url();
  const bob = await collaborator(browser, 'Bob');

  await open(page, `/workspaces/${workspaceId}/members`);
  await page.getByLabel('Email').fill(bob.email);
  await page.getByLabel('Role').selectOption('ADMIN');
  await page.getByRole('button', { name: 'Create invite link' }).click();
  const link = await page.getByRole('textbox', { name: 'Invitation link' }).inputValue();
  await open(bob.page, new URL(link).pathname);
  await bob.page.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(bob.page.getByRole('heading', { level: 1, name: 'Together' })).toBeVisible();

  await open(page, boardUrl);
  await open(bob.page, boardUrl);
  await Promise.all([live(page), live(bob.page)]);
  return { bob, boardUrl, atA: await canvasPoint(page), atB: await canvasPoint(bob.page) };
}

test('two users edit together, survive a disconnect and converge', async ({ page, browser }) => {
  test.setTimeout(90_000);
  const { bob, atA, atB } = await setup(page, browser);
  const bobPage = bob.page;
  await expect(
    page.getByRole('list', { name: 'People on this board' }).getByRole('listitem', { name: 'Bob' }),
  ).toBeVisible();

  // 1–2. Alice creates a sticky note; Bob receives it in real time.
  await page.keyboard.press('n');
  await page.mouse.click(atA(300, 300).x, atA(300, 300).y);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(items(bobPage)).toHaveText([/^Sticky note/]);

  // 3–4. Alice moves it; Bob sees the new position (note 200 × 200 centred on the click: 200–400).
  await drag(page, atA(300, 300), atA(500, 300));
  await expect.poll(async () => (await geometries(bobPage))[0]?.x).toBe(400);

  // 5. Independent elements: Bob adds a rectangle while Alice moves the note again.
  await bobPage.keyboard.press('r');
  await bobPage.mouse.click(atB(300, 550).x, atB(300, 550).y);
  await bobPage.keyboard.press('Escape');
  await drag(page, atA(500, 300), atA(500, 200));
  await expect(items(page)).toHaveText([/^Sticky note/, /^Rectangle/]);
  await expect.poll(async () => (await geometries(bobPage))[0]?.y).toBe(100);
  await Promise.all([saved(page), saved(bobPage)]);

  // 6–7. Bob loses the connection and moves the note offline; Alice moves the same note meanwhile and (8) adds an
  // ellipse. The conflicting change is resolved in favour of the committed version when Bob reconnects.
  await bob.disconnect();
  await expect(bobPage.getByTestId('connection-status')).not.toHaveAttribute('data-state', 'live');
  await bobPage.mouse.click(atB(5, 5).x, atB(5, 5).y);
  await drag(bobPage, atB(500, 200), atB(700, 200));
  await expect.poll(async () => (await geometries(bobPage))[0]?.x).toBe(600);
  await page.mouse.click(atA(5, 5).x, atA(5, 5).y);
  await drag(page, atA(500, 200), atA(500, 400));
  await page.keyboard.press('o');
  await page.mouse.click(atA(800, 500).x, atA(800, 500).y);
  await page.keyboard.press('Escape');
  await saved(page);

  // 9–10. Bob reconnects: missed operations are recovered and his stale change is replaced.
  await bob.reconnect();
  await expect(bobPage.getByTestId('connection-status')).toHaveAttribute('data-state', 'live', {
    timeout: 15_000,
  });
  await expect(items(bobPage)).toHaveText([/^Sticky note/, /^Rectangle/, /^Ellipse/], {
    timeout: 15_000,
  });
  await expect(bobPage.getByTestId('save-status')).toContainText('changed by someone else', {
    timeout: 15_000,
  });

  // 11. Both converge to the same state, which is also what the server stored.
  await saved(bobPage);
  const alice = await geometries(page);
  await expect.poll(() => geometries(bobPage)).toEqual(alice);
  expect(alice[0]).toMatchObject({ type: 'STICKY_NOTE', x: 400, y: 300 });
  await open(bobPage, bobPage.url());
  await expect.poll(() => geometries(bobPage)).toEqual(alice);
  await bob.context.close();
});

test('a user who loses access during the session is removed from the board', async ({
  page,
  browser,
}) => {
  const { bob } = await setup(page, browser);
  await page.getByRole('link', { name: 'Board settings' }).click();
  await page.getByLabel('Who can see it').selectOption('PRIVATE');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(bob.page.getByRole('alertdialog')).toContainText(
    'You no longer have access to this board',
    { timeout: 15_000 },
  );
  await expect(bob.page.getByTestId('connection-status')).toHaveAttribute('data-state', 'offline');
  await bob.context.close();
});
