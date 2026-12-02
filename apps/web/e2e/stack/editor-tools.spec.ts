import { expect, type Page, test } from '@playwright/test';

import { createBoard, createWorkspace, register, uniqueEmail } from './helpers';

/* Tool options (pen, highlighter and text styles), pasted text and the canvas context menu. */

const items = (page: Page) =>
  page.getByRole('list', { name: 'Board elements' }).getByRole('listitem');

const saved = (page: Page) =>
  expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');

async function newBoard(page: Page, name: string) {
  await register(page, uniqueEmail('tools'), 'Tools User');
  await createWorkspace(page, 'Tools');
  await createBoard(page, name);
  const canvas = page.getByTestId('board-canvas');
  await expect(canvas.locator('canvas').first()).toBeVisible();
  const box = (await canvas.boundingBox())!;
  return { url: page.url(), at: (x: number, y: number) => ({ x: box.x + x, y: box.y + y }) };
}

/** Reopens the board and waits until the editor is ready for input. */
async function reload(page: Page, url: string) {
  await page.goto(url);
  await expect(page.locator('html[data-hydrated="true"]')).toBeAttached();
  await expect(page.getByTestId('board-canvas').locator('canvas').first()).toBeVisible();
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}

/** Dispatches a paste event carrying text, as the browser does for Ctrl/⌘ + V. */
async function pasteText(page: Page, text: string) {
  await page.evaluate((value) => {
    const transfer = new DataTransfer();
    transfer.setData('text/plain', value);
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true }));
  }, text);
}

test('pen and highlighter use the colour and width chosen in the tool options', async ({
  page,
}) => {
  const { url, at } = await newBoard(page, 'Colours');
  await page.keyboard.press('p');
  const pen = page.getByRole('complementary', { name: 'Pen options' });
  await pen.getByRole('radio', { name: '#dc2626' }).click();
  await pen.getByRole('radio', { name: 'Thick' }).click();
  await drag(page, at(100, 100), at(400, 160));

  await page.keyboard.press('m');
  const highlighter = page.getByRole('complementary', { name: 'Highlighter options' });
  await highlighter.getByRole('radio', { name: '#60a5fa' }).click();
  await drag(page, at(100, 300), at(400, 300));

  await expect(items(page)).toHaveText(['Drawing', 'Highlight']);
  await expect(items(page).nth(0)).toHaveAttribute('data-color', '#dc2626');
  await expect(items(page).nth(1)).toHaveAttribute('data-color', '#60a5fa');
  await saved(page);

  // The choice is remembered for the next strokes, also after a reload.
  await reload(page, url);
  await page.keyboard.press('p');
  await expect(
    page
      .getByRole('complementary', { name: 'Pen options' })
      .getByRole('radio', { name: '#dc2626' }),
  ).toHaveAttribute('aria-checked', 'true');
  await expect(items(page).nth(0)).toHaveAttribute('data-color', '#dc2626');
});

test('styles text boxes as headings, bold and italic; the style persists', async ({ page }) => {
  const { url, at } = await newBoard(page, 'Typography');

  // The text tool's options apply to the next text box.
  await page.keyboard.press('t');
  const options = page.getByRole('complementary', { name: 'Text options' });
  await options.getByLabel('Text style').selectOption('heading1');
  await options.getByRole('button', { name: 'Italic' }).click();
  await options.getByRole('radio', { name: '#2563eb' }).click();
  await page.mouse.click(at(300, 200).x, at(300, 200).y);
  await page.keyboard.type('Roadmap');
  await page.mouse.click(at(700, 500).x, at(700, 500).y);
  await expect(items(page)).toHaveText(['Text: Roadmap']);
  await expect(items(page).nth(0)).toHaveAttribute('data-color', '#2563eb');

  // Change it from the properties panel: size and bold.
  await page.mouse.click(at(310, 200).x, at(310, 200).y);
  const panel = page.getByRole('complementary', { name: 'Properties' });
  await expect(panel.getByLabel('Text style')).toHaveValue('heading1');
  await expect(panel.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.getByRole('button', { name: 'Italic' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await panel.getByLabel('Font size').selectOption('72');
  await panel.getByRole('button', { name: 'Bold' }).click();
  await saved(page);

  await reload(page, url);
  await expect(items(page)).toHaveText(['Text: Roadmap']);
  await page.mouse.click(at(310, 200).x, at(310, 200).y);
  await expect(panel.getByLabel('Font size')).toHaveValue('72');
  await expect(panel.getByRole('button', { name: 'Bold' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(panel.getByRole('button', { name: 'Italic' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // Taller text needs a taller box: the box grew with the font size.
  const height = await items(page)
    .nth(0)
    .evaluate((item) => Number((item as HTMLElement).dataset.height));
  expect(height).toBeGreaterThanOrEqual(72);
});

test('pasted text becomes a text box at the pointer', async ({ page }) => {
  const { url, at } = await newBoard(page, 'Paste');
  await page.mouse.move(at(400, 300).x, at(400, 300).y);
  await pasteText(page, 'Agenda\nIntro\nDemo');
  await expect(items(page)).toHaveText(['Text: Agenda\nIntro\nDemo (selected)']);
  const box = await items(page)
    .nth(0)
    .evaluate((item) => {
      const d = (item as HTMLElement).dataset;
      return { x: Number(d.x), y: Number(d.y), width: Number(d.width), height: Number(d.height) };
    });
  expect(Math.abs(box.x + box.width / 2 - 400)).toBeLessThanOrEqual(2);
  expect(Math.abs(box.y + box.height / 2 - 300)).toBeLessThanOrEqual(2);
  // Three lines of 24 px text.
  expect(box.height).toBeGreaterThanOrEqual(72);
  await saved(page);
  await reload(page, url);
  await expect(items(page)).toHaveText(['Text: Agenda\nIntro\nDemo']);
});

test('the context menu acts on the right-clicked element and on empty canvas', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const { at } = await newBoard(page, 'Menu');
  await page.keyboard.press('r');
  await page.mouse.click(at(300, 300).x, at(300, 300).y);
  await page.keyboard.press('Escape');
  await expect(items(page)).toHaveText(['Rectangle']);

  // Right click selects the element and offers its actions (the open menu hides the rest of the page from
  // assistive technology, so the element list is checked once it closes).
  await page.mouse.click(at(300, 300).x, at(300, 300).y, { button: 'right' });
  const menu = page.getByRole('menu', { name: 'Canvas actions' });
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(items(page)).toHaveText(['Rectangle (selected)']);
  await page.mouse.click(at(300, 300).x, at(300, 300).y, { button: 'right' });
  await menu.getByRole('menuitem', { name: /Duplicate/ }).click();
  await expect(menu).toBeHidden();
  await expect(items(page)).toHaveText(['Rectangle', 'Rectangle (selected)']);

  // Copy, then paste on empty canvas where the menu was opened.
  await page.mouse.click(at(300, 300).x, at(300, 300).y, { button: 'right' });
  await menu.getByRole('menuitem', { name: /Copy/ }).click();
  await page.mouse.click(at(800, 500).x, at(800, 500).y, { button: 'right' });
  await menu.getByRole('menuitem', { name: /Paste here/ }).click();
  await expect(items(page)).toHaveCount(3);
  await expect
    .poll(() =>
      items(page)
        .nth(2)
        .evaluate((item) => {
          const d = (item as HTMLElement).dataset;
          return { x: Number(d.x), y: Number(d.y) };
        }),
    )
    .toEqual({ x: 720, y: 440 });

  // Order and delete from the menu.
  await page.mouse.click(at(800, 500).x, at(800, 500).y, { button: 'right' });
  await menu.getByRole('menuitem', { name: 'Order' }).click();
  await page.getByRole('menuitem', { name: /Send to back/ }).click();
  await expect(items(page).nth(0)).toHaveText('Rectangle (selected)');
  await page.mouse.click(at(800, 500).x, at(800, 500).y, { button: 'right' });
  await menu.getByRole('menuitem', { name: /Delete/ }).click();
  await expect(items(page)).toHaveCount(2);

  // Empty canvas: select all.
  await page.mouse.click(at(900, 150).x, at(900, 150).y, { button: 'right' });
  await menu.getByRole('menuitem', { name: /Select all/ }).click();
  await expect(items(page)).toHaveText(['Rectangle (selected)', 'Rectangle (selected)']);
});
