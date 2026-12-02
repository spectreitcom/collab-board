import { expect, type Page, test } from '@playwright/test';

import { createBoard, createWorkspace, open, register, uniqueEmail } from './helpers';

/*
 * Canvas persistence (Phase 5): autosave as board operations, snapshot on load, version conflicts and retries.
 * Real-time updates arrive in Phase 6, so a second editor only sees changes after loading the board.
 */

const items = (page: Page) =>
  page.getByRole('list', { name: 'Board elements' }).getByRole('listitem');
const saveStatus = (page: Page) => page.getByTestId('save-status');

async function geometry(page: Page, index: number) {
  return items(page)
    .nth(index)
    .evaluate((item) => {
      const d = (item as HTMLElement).dataset;
      return { x: Number(d.x), y: Number(d.y), width: Number(d.width), height: Number(d.height) };
    });
}

async function canvasPoint(page: Page) {
  const canvas = page.getByTestId('board-canvas');
  await expect(canvas.locator('canvas').first()).toBeVisible();
  const box = (await canvas.boundingBox())!;
  return (x: number, y: number) => ({ x: box.x + x, y: box.y + y });
}

async function openBoard(page: Page, url: string) {
  await open(page, url);
  return canvasPoint(page);
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}

async function newBoard(page: Page, name: string) {
  await register(page, uniqueEmail('persist'), 'Persist User');
  await createWorkspace(page, 'Persistence');
  await createBoard(page, name);
  return { url: page.url(), at: await canvasPoint(page) };
}

test('saves content automatically; the board is restored after reloading and in another tab', async ({
  page,
  context,
}) => {
  const { url, at } = await newBoard(page, 'Persisted');
  await expect(saveStatus(page)).toHaveText('All changes saved');

  // Two rectangles (160 × 120 centred on the click), a connector between them and a pen stroke.
  for (const [x, y] of [
    [150, 200],
    [550, 200],
  ] as const) {
    await page.keyboard.press('r');
    await page.mouse.click(at(x, y).x, at(x, y).y);
  }
  await page.keyboard.press('Escape');
  await page.keyboard.press('l');
  await drag(page, at(150, 200), at(550, 210));
  await page.keyboard.press('p');
  await drag(page, at(200, 450), at(500, 500));
  await page.keyboard.press('Escape');
  await expect(items(page)).toHaveText(['Rectangle', 'Rectangle', 'Connector', 'Drawing']);

  const saved = page.waitForResponse(
    (r) => r.url().endsWith('/operations') && r.request().method() === 'POST',
  );
  await expect(saveStatus(page)).toHaveAttribute('data-status', 'saving');
  expect((await saved).status()).toBe(200);
  await expect(saveStatus(page)).toHaveAttribute('data-status', 'saved');
  const before = await Promise.all([0, 1, 2, 3].map((i) => geometry(page, i)));

  await open(page, url);
  await expect(items(page)).toHaveText(['Rectangle', 'Rectangle', 'Connector', 'Drawing']);
  expect(await Promise.all([0, 1, 2, 3].map((i) => geometry(page, i)))).toEqual(before);

  const second = await context.newPage();
  await openBoard(second, url);
  await expect(items(second)).toHaveText(['Rectangle', 'Rectangle', 'Connector', 'Drawing']);

  // Deleting a connected element (and with it the connector) is saved as well.
  const point = await canvasPoint(page);
  await page.mouse.click(point(550, 200).x, point(550, 200).y);
  await page.keyboard.press('Delete');
  await expect(items(page)).toHaveText(['Rectangle', 'Drawing']);
  await expect(saveStatus(page)).toHaveAttribute('data-status', 'saved');
  await open(second, url);
  await expect(items(second)).toHaveText(['Rectangle', 'Drawing']);
});

test('a change to an element modified elsewhere is replaced by the newer version', async ({
  page,
  context,
}) => {
  const { url, at } = await newBoard(page, 'Conflicts');
  await page.keyboard.press('r');
  await page.mouse.click(at(300, 300).x, at(300, 300).y);
  await page.keyboard.press('Escape');
  await expect(saveStatus(page)).toHaveAttribute('data-status', 'saved');

  // A second tab opens the same version of the rectangle (220–380, 240–360).
  const other = await context.newPage();
  const otherAt = await openBoard(other, url);
  await expect(items(other)).toHaveText(['Rectangle']);

  // The first tab moves it 200 to the right and saves.
  await drag(page, at(300, 300), at(500, 300));
  await expect.poll(() => geometry(page, 0)).toMatchObject({ x: 420, y: 240 });
  await expect(saveStatus(page)).toHaveAttribute('data-status', 'saved');

  // The second tab, still on the old version, moves it down: the server rejects the stale version and returns the
  // authoritative state, which replaces the local change.
  await drag(other, otherAt(300, 300), otherAt(300, 450));
  await expect(saveStatus(other)).toContainText('changed by someone else');
  await expect.poll(() => geometry(other, 0)).toMatchObject({ x: 420, y: 240 });

  // The newer version wins after reloading too.
  await open(other, url);
  await expect.poll(() => geometry(other, 0)).toMatchObject({ x: 420, y: 240 });
});

test('keeps changes while the API is unreachable and saves them once it is back', async ({
  page,
}) => {
  const { url, at } = await newBoard(page, 'Offline');
  await page.route('**/api/v1/boards/*/operations', (route) => route.abort('internetdisconnected'));

  await page.keyboard.press('r');
  await page.mouse.click(at(300, 300).x, at(300, 300).y);
  await page.keyboard.press('Escape');
  await expect(saveStatus(page)).toHaveAttribute('data-status', 'retrying');
  await expect(saveStatus(page)).toContainText('Offline');

  await page.unrouteAll();
  // Retries back off (1 s, 2 s, …); the same operation is re-sent and committed once.
  await expect(saveStatus(page)).toHaveAttribute('data-status', 'saved', { timeout: 15_000 });
  await open(page, url);
  await expect(items(page)).toHaveText(['Rectangle']);
});
