import { expect, type Page, test } from '@playwright/test';

import { createBoard, createWorkspace, register, uniqueEmail } from './helpers';

/** 3×2 PNG. */
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEklEQVR4nGP4z8DAwMDAwMDAAAD/BwECN0aUAAAAAElFTkSuQmCC';

async function openEditor(page: Page, name: string) {
  await register(page, uniqueEmail('media'), 'Media User');
  await createWorkspace(page, 'Media team');
  await createBoard(page, name);
  const canvas = page.getByTestId('board-canvas');
  await expect(canvas.locator('canvas').first()).toBeVisible();
  const box = (await canvas.boundingBox())!;
  const at = (x: number, y: number) => ({ x: box.x + x, y: box.y + y });
  return { canvas, at };
}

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

/** Dispatches a paste event carrying files or text, as the browser does for Ctrl/⌘ + V. */
async function paste(page: Page, data: { pngName?: string; text?: string }) {
  await page.evaluate(
    ({ base64, pngName, text }) => {
      const transfer = new DataTransfer();
      if (pngName) {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        transfer.items.add(new File([bytes], pngName, { type: 'image/png' }));
      }
      if (text) transfer.setData('text/plain', text);
      window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true }));
    },
    { base64: PNG_BASE64, ...data },
  );
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}

test('uploads images from the file picker, the clipboard and drag and drop', async ({ page }) => {
  const { canvas, at } = await openEditor(page, 'Moodboard');

  // The image content is served from private storage through a presigned URL on our own origin.
  const stored = page.waitForResponse(
    (r) =>
      r.url().includes('/storage/') && r.url().includes('X-Amz-Signature') && r.status() === 200,
  );
  await page.getByLabel('Choose images').setInputFiles({
    name: 'diagram.png',
    mimeType: 'image/png',
    buffer: Buffer.from(PNG_BASE64, 'base64'),
  });
  await expect(items(page)).toHaveText(['Image: diagram (selected)']);
  await stored;

  const point = at(500, 300);
  await page.mouse.move(point.x, point.y);
  await paste(page, { pngName: 'pasted.png' });
  await expect(items(page)).toHaveCount(2);
  await expect(items(page).last()).toHaveText('Image: pasted (selected)');

  const dropped = await page.evaluateHandle((base64) => {
    const transfer = new DataTransfer();
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    transfer.items.add(new File([bytes], 'dropped.png', { type: 'image/png' }));
    return transfer;
  }, PNG_BASE64);
  const target = at(200, 450);
  await canvas.dispatchEvent('dragover', {
    dataTransfer: dropped,
    clientX: target.x,
    clientY: target.y,
  });
  await canvas.dispatchEvent('drop', {
    dataTransfer: dropped,
    clientX: target.x,
    clientY: target.y,
  });
  await expect(items(page)).toHaveCount(3);
  await expect(items(page).last()).toHaveText('Image: dropped (selected)');

  // Alternative text from the properties panel.
  await page
    .getByRole('complementary', { name: 'Properties' })
    .getByLabel('Alternative text')
    .fill('Team photo');
  await page.keyboard.press('Enter');
  await expect(items(page).last()).toHaveText('Image: Team photo (selected)');
});

test('rejects files that are not images', async ({ page }) => {
  await openEditor(page, 'Rejects');
  await page.getByLabel('Choose images').setInputFiles({
    name: 'fake.png',
    mimeType: 'image/png',
    buffer: Buffer.from('<html>not an image</html>'),
  });
  await expect(page.getByRole('alert')).toContainText('Could not add the file');
  await expect(items(page)).toHaveCount(0);
});

test('pasted video links play in place; other links become cards', async ({ page }) => {
  const { at } = await openEditor(page, 'Links');
  const point = at(450, 320);
  await page.mouse.move(point.x, point.y);
  await paste(page, { text: 'https://youtu.be/dQw4w9WgXcQ' });
  await expect(items(page).first()).toHaveText(/^YouTube video: .+ \(selected\)$/);

  // Double-click plays the video in an iframe from the privacy-enhanced YouTube domain.
  await page.mouse.dblclick(point.x, point.y);
  const player = page.locator('iframe');
  await expect(player).toHaveAttribute(
    'src',
    /^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?/,
  );
  await page.getByRole('button', { name: 'Close video' }).click();
  await expect(player).toHaveCount(0);

  // The toolbar dialog adds ordinary links as cards (the preview depends on network access, the card does not).
  await page.getByRole('button', { name: 'Link or video' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a link or video' });
  await dialog.getByLabel('Address').fill('example.com');
  await expect(dialog.getByText('A link card with a preview will be added.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Add to board' }).click();
  await expect(items(page)).toHaveCount(2);
  await expect(items(page).last()).toHaveText(/^Link: .+ \(selected\)$/);
  await expect(page.getByRole('list', { name: 'Uploads' }).getByRole('status')).toHaveCount(0, {
    timeout: 15_000,
  });
});

test('draws with the pen and the highlighter and erases strokes', async ({ page }) => {
  const { at } = await openEditor(page, 'Sketch');
  await page.keyboard.press('p');
  await drag(page, at(100, 100), at(400, 160));
  await page.keyboard.press('m');
  await drag(page, at(100, 300), at(400, 300));
  await expect(items(page)).toHaveText(['Drawing', 'Highlight']);

  await page.keyboard.press('e');
  // Crossing the pen stroke removes it; the highlight is not touched.
  await drag(page, at(250, 60), at(250, 200));
  await expect(items(page)).toHaveText(['Highlight']);
});

test('connects elements; connectors follow moves, re-attach and are removed with their element', async ({
  page,
}) => {
  const { at } = await openEditor(page, 'Flow');
  // Rectangles are 160 × 120, centred on the click: A (40–200, 140–260), B (440–600, 140–260), C (40–200, 390–510).
  for (const [x, y] of [
    [120, 200],
    [520, 200],
    [120, 450],
  ] as const) {
    await page.keyboard.press('r');
    const p = at(x, y);
    await page.mouse.click(p.x, p.y);
  }
  await page.keyboard.press('Escape');
  const empty = at(800, 620);

  await page.keyboard.press('l');
  await drag(page, at(120, 200), at(520, 210));
  await expect(items(page)).toHaveText([
    'Rectangle',
    'Rectangle',
    'Rectangle',
    'Connector (selected)',
  ]);
  // Facing sides: A's right edge to B's left edge.
  expect(await geometry(page, 3)).toMatchObject({ x: 200, y: 200, width: 240 });

  // Moving B drags the connector end along: now A's right side to B's left side at (440, 420).
  await page.mouse.click(empty.x, empty.y);
  await drag(page, at(520, 200), at(520, 420));
  await expect
    .poll(() => geometry(page, 3))
    .toMatchObject({ x: 200, y: 200, width: 240, height: 220 });

  // Select the connector on its line, then drop its end handle on C: it re-attaches (A bottom → C top).
  await page.mouse.click(empty.x, empty.y);
  await page.mouse.click(at(320, 310).x, at(320, 310).y);
  await expect(items(page).last()).toHaveText('Connector (selected)');
  await drag(page, at(440, 420), at(120, 470));
  await expect.poll(() => geometry(page, 3)).toMatchObject({ x: 120, y: 260, height: 130 });

  // Connector styling from the properties panel.
  const panel = page.getByRole('complementary', { name: 'Properties' });
  await panel.getByRole('radio', { name: 'Dashed' }).click();
  await expect(panel.getByRole('radio', { name: 'Dashed' })).toHaveAttribute(
    'aria-checked',
    'true',
  );

  // Deleting a connected element deletes its connectors (cascade).
  await page.mouse.click(empty.x, empty.y);
  await page.mouse.click(at(120, 200).x, at(120, 200).y);
  await expect(items(page).first()).toHaveText('Rectangle (selected)');
  await page.keyboard.press('Delete');
  await expect(items(page)).toHaveText(['Rectangle', 'Rectangle']);
});
