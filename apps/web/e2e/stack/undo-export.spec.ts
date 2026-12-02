import { readFile } from 'node:fs/promises';

import { expect, type Page, test } from '@playwright/test';

import { createBoard, createWorkspace, open, register, uniqueEmail } from './helpers';

/* Phase 6b: user-specific undo/redo (spec 15) and PNG export (spec 18). */

const items = (page: Page) =>
  page.getByRole('list', { name: 'Board elements' }).getByRole('listitem');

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

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}

const saved = (page: Page) =>
  expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');

async function newBoard(page: Page, name: string) {
  await register(page, uniqueEmail('history'), 'History User');
  await createWorkspace(page, 'History');
  await createBoard(page, name);
  return { url: page.url(), at: await canvasPoint(page) };
}

test('undoes and redoes own changes, including deletions, and saves the result', async ({
  page,
}) => {
  const { url, at } = await newBoard(page, 'Undo');
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  const redo = page.getByRole('button', { name: 'Redo', exact: true });
  await expect(undo).toBeDisabled();

  // Rectangle 160 × 120 centred on the click (220–380, 240–360), then moved 200 to the right.
  await page.keyboard.press('r');
  await page.mouse.click(at(300, 300).x, at(300, 300).y);
  await drag(page, at(300, 300), at(500, 300));
  await expect.poll(() => geometry(page, 0)).toMatchObject({ x: 420, y: 240 });

  await page.keyboard.press('Control+z');
  await expect.poll(() => geometry(page, 0)).toMatchObject({ x: 220, y: 240 });
  await undo.click();
  await expect(items(page)).toHaveCount(0);
  await expect(undo).toBeDisabled();

  await page.keyboard.press('Control+Shift+z');
  await expect(items(page)).toHaveCount(1);
  await redo.click();
  await expect.poll(() => geometry(page, 0)).toMatchObject({ x: 420, y: 240 });
  await expect(redo).toBeDisabled();

  // Deleting and undoing restores the element (a RESTORE operation on the server).
  await page.mouse.click(at(500, 300).x, at(500, 300).y);
  await page.keyboard.press('Delete');
  await expect(items(page)).toHaveCount(0);
  await saved(page);
  await page.keyboard.press('Control+z');
  await expect(items(page)).toHaveCount(1);
  await saved(page);

  await open(page, url);
  await expect(items(page)).toHaveText(['Rectangle']);
  await expect.poll(() => geometry(page, 0)).toMatchObject({ x: 420, y: 240 });
});

test('refuses to undo over another user’s change', async ({ page, context }) => {
  const { url, at } = await newBoard(page, 'Undo conflicts');
  await page.keyboard.press('r');
  await page.mouse.click(at(300, 300).x, at(300, 300).y);
  await page.keyboard.press('Escape');
  await drag(page, at(300, 300), at(500, 300));
  await saved(page);

  // Another editor (a second tab: undo history is per editor) moves the same rectangle down.
  const other = await context.newPage();
  await open(other, url);
  const otherAt = await canvasPoint(other);
  await expect(items(other)).toHaveCount(1);
  await drag(other, otherAt(500, 300), otherAt(500, 450));
  await expect.poll(() => geometry(page, 0)).toMatchObject({ x: 420, y: 390 });

  // Undoing the first tab's move would overwrite that change: refused, nothing changes.
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('history-notice')).toContainText('someone else changed');
  await expect.poll(() => geometry(page, 0)).toMatchObject({ x: 420, y: 390 });
});

test('exports the board as PNG', async ({ page }) => {
  const { at } = await newBoard(page, 'Export me');
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeDisabled();
  for (const [x, y] of [
    [200, 200],
    [600, 400],
  ] as const) {
    await page.keyboard.press('n');
    await page.mouse.click(at(x, y).x, at(x, y).y);
    await page.keyboard.press('Escape');
  }
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export as PNG' });
  await expect(dialog.getByLabel('Selected elements (nothing selected)')).toBeDisabled();
  await dialog.getByLabel('Resolution').selectOption('2');
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download PNG' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('Export me.png');

  // Two 200 × 200 notes centred at (200, 200) and (600, 400): content 100–700 × 100–500, plus 24 px padding, at 2×.
  const png = await readFile(await file.path());
  expect(png.subarray(1, 4).toString('ascii')).toBe('PNG');
  expect({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) }).toEqual({
    width: (600 + 48) * 2,
    height: (400 + 48) * 2,
  });
  await expect(dialog).toBeHidden();
});
