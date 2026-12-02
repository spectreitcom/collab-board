import { expect, type Page, test } from '@playwright/test';

import { createBoard, createWorkspace, open, register, uniqueEmail } from './helpers';

/*
 * Board editor. The canvas is a bitmap, so assertions use the accessible element list ("Board elements"), whose
 * items carry the element geometry as `data-*` attributes.
 */

async function openEditor(page: Page, name: string) {
  await register(page, uniqueEmail('canvas'), 'Canvas User');
  await createWorkspace(page, 'Canvas team');
  await createBoard(page, name);
  const canvas = page.getByTestId('board-canvas');
  await expect(canvas.locator('canvas').first()).toBeVisible();
  const box = (await canvas.boundingBox())!;
  /** Page coordinates of a canvas point. At the initial viewport, world = canvas coordinates. */
  const at = (x: number, y: number) => ({ x: box.x + x, y: box.y + y });
  return { canvas, at };
}

const elementList = (page: Page) =>
  page.getByRole('list', { name: 'Board elements' }).getByRole('listitem');

interface ElementInfo {
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
}

async function elements(page: Page): Promise<ElementInfo[]> {
  return elementList(page).evaluateAll((items) =>
    items.map((item) => {
      const d = (item as HTMLElement).dataset;
      return {
        type: d.type!,
        x: Number(d.x),
        y: Number(d.y),
        width: Number(d.width),
        height: Number(d.height),
        color: d.color!,
      };
    }),
  );
}

test('creates, edits, moves, reorders and deletes elements', async ({ page }) => {
  const { at } = await openEditor(page, 'Canvas basics');
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');

  // Sticky note via keyboard shortcut; the text editor opens immediately.
  await page.keyboard.press('n');
  await expect(page.getByRole('button', { name: 'Sticky note' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const point = at(400, 300);
  await page.mouse.click(point.x, point.y);
  const editor = page.getByRole('textbox', { name: 'Edit text' });
  await expect(editor).toBeFocused();
  await editor.fill('Hello canvas');
  await page.keyboard.press('Escape');
  await expect(elementList(page)).toHaveText(['Sticky note: Hello canvas (selected)']);
  await expect(page.getByRole('button', { name: 'Select' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // Drag it by 200 × 100.
  const [before] = await elements(page);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + 100, point.y + 50, { steps: 5 });
  await page.mouse.move(point.x + 200, point.y + 100, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await elements(page))[0]!.x).toBeCloseTo(before!.x + 200, 0);
  expect((await elements(page))[0]!.y).toBeCloseTo(before!.y + 100, 0);

  // Draw a rectangle from the toolbar.
  await page.getByRole('button', { name: 'Rectangle' }).click();
  const from = at(80, 80);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 160, from.y + 100, { steps: 4 });
  await page.mouse.up();
  await expect(elementList(page)).toHaveText(['Sticky note: Hello canvas', 'Rectangle (selected)']);
  const rectangle = (await elements(page))[1]!;
  expect(rectangle).toMatchObject({ type: 'RECTANGLE', x: 80, y: 80, width: 160, height: 100 });

  // Layer order from the properties panel, then from the keyboard.
  const panel = page.getByRole('complementary', { name: 'Properties' });
  await panel.getByRole('button', { name: 'Send to back' }).click();
  await expect(elementList(page)).toHaveText(['Rectangle (selected)', 'Sticky note: Hello canvas']);
  await page.keyboard.press('Control+Shift+BracketRight');
  await expect(elementList(page).last()).toHaveText('Rectangle (selected)');

  // Colour change, duplicate and delete.
  await panel.getByRole('radio', { name: '#fbcfe8' }).click();
  await expect
    .poll(async () => (await elements(page)).find((e) => e.type === 'RECTANGLE')!.color)
    .toBe('#fbcfe8');
  await page.keyboard.press('Control+d');
  await expect(elementList(page)).toHaveCount(3);
  await page.keyboard.press('Delete');
  await page.keyboard.press('Control+a');
  await expect(elementList(page)).toHaveText([
    'Sticky note: Hello canvas (selected)',
    'Rectangle (selected)',
  ]);
  await page.keyboard.press('Escape');
  await expect(elementList(page)).toHaveText(['Sticky note: Hello canvas', 'Rectangle']);

  // Changes are saved automatically; a direct load (server render, then the editor in the browser) restores them.
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
  const saved = await elements(page);
  await open(page, page.url());
  await expect(page.getByTestId('board-canvas').locator('canvas').first()).toBeVisible();
  await expect(elementList(page)).toHaveText(['Sticky note: Hello canvas', 'Rectangle']);
  expect(await elements(page)).toEqual(saved);
});

test('resizes (optionally keeping the ratio) and rotates with the transformer handles', async ({
  page,
}) => {
  const { at } = await openEditor(page, 'Transforms');
  await page.getByRole('button', { name: 'Rectangle' }).click();
  const from = at(200, 200);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 200, from.y + 100, { steps: 4 });
  await page.mouse.up();
  await expect
    .poll(async () => (await elements(page))[0])
    .toMatchObject({
      x: 200,
      y: 200,
      width: 200,
      height: 100,
    });

  const drag = async (start: { x: number; y: number }, dx: number, dy: number, shift = false) => {
    if (shift) await page.keyboard.down('Shift');
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + dx / 2, start.y + dy / 2, { steps: 3 });
    await page.mouse.move(start.x + dx, start.y + dy, { steps: 3 });
    await page.mouse.up();
    if (shift) await page.keyboard.up('Shift');
  };

  // Right-middle handle: only the width changes.
  await drag(at(400, 250), 100, 0);
  await expect
    .poll(async () => (await elements(page))[0])
    .toMatchObject({ x: 200, width: 300, height: 100 });

  // Bottom-right corner with Shift keeps the 3:1 ratio.
  await drag(at(500, 300), 150, 0, true);
  const scaled = (await elements(page))[0]!;
  expect(scaled.width / scaled.height).toBeCloseTo(3, 1);
  expect(scaled.width).toBeGreaterThan(300);

  // Rotation handle sits above the top-centre; dragging it to the right rotates clockwise.
  const top = at(200 + scaled.width / 2, 200 - 50);
  await drag(top, 300, 200);
  await expect(page.getByLabel('Rotation')).not.toHaveValue('0');
});

test('locks elements against editing', async ({ page }) => {
  const { at } = await openEditor(page, 'Locks');
  await page.getByRole('button', { name: 'Ellipse' }).click();
  const point = at(300, 300);
  await page.mouse.click(point.x, point.y);
  const panel = page.getByRole('complementary', { name: 'Properties' });
  await panel.getByRole('button', { name: 'Lock' }).click();
  await expect(elementList(page)).toHaveText(['Ellipse (locked) (selected)']);
  await expect(panel.getByText('Locked elements cannot be edited.')).toBeVisible();

  const [before] = await elements(page);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Delete');
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + 120, point.y, { steps: 5 });
  await page.mouse.up();
  const [after] = await elements(page);
  expect(after).toMatchObject({ x: before!.x, y: before!.y });

  await page.mouse.click(point.x, point.y);
  await panel.getByRole('button', { name: 'Unlock' }).click();
  await page.keyboard.press('Delete');
  await expect(elementList(page)).toHaveCount(0);
});

test('zooms with the controls, Cmd/Ctrl + wheel and zoom to fit; the plain wheel pans', async ({
  page,
}) => {
  const { at } = await openEditor(page, 'Navigation');
  const zoomLabel = page
    .getByRole('group', { name: 'Zoom' })
    .getByRole('button', { name: /^Zoom \d+%/ });
  await expect(zoomLabel).toHaveText('100%');
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect(zoomLabel).toHaveText('125%');
  await zoomLabel.click();
  await expect(zoomLabel).toHaveText('100%');

  const centre = at(400, 300);
  await page.mouse.move(centre.x, centre.y);
  // Without a modifier the wheel scrolls the board instead of zooming.
  await page.keyboard.press('n');
  await page.mouse.click(centre.x, centre.y);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.mouse.wheel(0, 250);
  await expect(zoomLabel).toHaveText('100%');
  // The 200 × 200 note centred at (400, 300) now spans y −50…150 on screen.
  await page.mouse.click(centre.x, centre.y);
  await expect(elementList(page)).toHaveText(['Sticky note']);
  const scrolled = at(400, 100);
  await page.mouse.click(scrolled.x, scrolled.y);
  await expect(elementList(page)).toHaveText(['Sticky note (selected)']);
  await page.keyboard.press('Escape');

  // Cmd (Ctrl elsewhere) + wheel zooms.
  await page.keyboard.down('ControlOrMeta');
  await page.mouse.wheel(0, -400);
  await page.keyboard.up('ControlOrMeta');
  await expect(zoomLabel).not.toHaveText('100%');

  // Zoom to fit centres the content.
  await page.getByRole('button', { name: 'Zoom to fit' }).click();
  await expect(zoomLabel).not.toHaveText('100%');
});

test('pans with Space + drag (also right after a toolbar click) and with the hand tool', async ({
  page,
}) => {
  const { at } = await openEditor(page, 'Panning');
  await page.keyboard.press('n');
  const note = at(400, 300);
  await page.mouse.click(note.x, note.y);
  await page.keyboard.press('Escape');
  const [before] = await elements(page);

  // A toolbar click must not keep focus, or Space would press the button instead of panning.
  await page.getByRole('button', { name: 'Select' }).click();
  await page.keyboard.press('Escape');
  await expect(elementList(page)).toHaveText(['Sticky note']);

  const empty = at(700, 500);
  await page.keyboard.down('Space');
  await page.mouse.move(empty.x, empty.y);
  await page.mouse.down();
  await page.mouse.move(empty.x - 300, empty.y - 100, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Space');

  // The view moved by (-300, -100); the element itself did not.
  expect((await elements(page))[0]).toMatchObject({ x: before!.x, y: before!.y });
  await page.mouse.click(note.x, note.y);
  await expect(elementList(page)).toHaveText(['Sticky note']);
  const moved = at(100, 200);
  await page.mouse.click(moved.x, moved.y);
  await expect(elementList(page)).toHaveText(['Sticky note (selected)']);

  // The hand tool pans back.
  await page.keyboard.press('h');
  await page.mouse.move(empty.x - 300, empty.y - 100);
  await page.mouse.down();
  await page.mouse.move(empty.x, empty.y, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.press('v');
  await page.keyboard.press('Escape');
  await page.mouse.click(note.x, note.y);
  await expect(elementList(page)).toHaveText(['Sticky note (selected)']);
});

test('archived boards open read-only', async ({ page }) => {
  await openEditor(page, 'Frozen');
  await page.getByRole('link', { name: 'Board settings' }).click();
  await page.getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByText('Archived (read-only)')).toBeVisible();
  await page.getByRole('link', { name: 'Open board' }).click();
  await expect(page.getByText('Archived — read-only')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sticky note' })).toHaveCount(0);
  await page.keyboard.press('n');
  await expect(page.getByRole('button', { name: 'Select' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByText('This board is empty.')).toBeVisible();
});

/**
 * Acceptance criterion of Phase 4: smooth editing with several hundred elements. Seeds 512 elements through the UI
 * (8 notes, then six rounds of select all + duplicate), so it runs against development and production builds, and
 * measures the frame rate (requestAnimationFrame) while panning, wheel-zooming and dragging.
 */
test('stays smooth with 512 elements', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const { at } = await openEditor(page, 'Performance');
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('n');
    const p = at(120 + (i % 4) * 160, 120 + Math.floor(i / 4) * 200);
    await page.mouse.click(p.x, p.y);
    await page.getByRole('textbox', { name: 'Edit text' }).fill(`Note ${i + 1}`);
    await page.keyboard.press('Escape');
  }
  for (let round = 0; round < 6; round++) {
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+d');
  }
  await expect(elementList(page)).toHaveCount(512);
  await page.keyboard.press('Escape');
  // 512 new elements are saved in a few batches.
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved', {
    timeout: 30_000,
  });

  const measure = async (gesture: () => Promise<void>) => {
    await page.evaluate(() => {
      const w = window as unknown as { __frames: number[]; __measuring: boolean };
      w.__frames = [];
      w.__measuring = true;
      const tick = (t: number) => {
        w.__frames.push(t);
        if (w.__measuring) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await gesture();
    return page.evaluate(() => {
      const w = window as unknown as { __frames: number[]; __measuring: boolean };
      w.__measuring = false;
      const frames = w.__frames;
      const intervals = frames.slice(1).map((t, i) => t - frames[i]!);
      const sorted = [...intervals].sort((a, b) => a - b);
      const duration = frames[frames.length - 1]! - frames[0]!;
      return {
        fps: Math.round(((frames.length - 1) / duration) * 1000),
        p95FrameMs: Math.round(sorted[Math.floor(sorted.length * 0.95)]! * 10) / 10,
      };
    });
  };

  // Fit everything on screen: the worst case for drawing.
  await page.getByRole('button', { name: 'Zoom to fit' }).click();
  const centre = at(400, 300);

  await page.keyboard.press('h');
  const pan = await measure(async () => {
    await page.mouse.move(centre.x, centre.y);
    await page.mouse.down();
    for (let i = 0; i < 60; i++) await page.mouse.move(centre.x + i * 4, centre.y + i * 2);
    await page.mouse.up();
  });
  await page.getByRole('button', { name: 'Zoom to fit' }).click();

  const zoom = await measure(async () => {
    await page.mouse.move(centre.x, centre.y);
    await page.keyboard.down('ControlOrMeta');
    for (let i = 0; i < 30; i++) await page.mouse.wheel(0, i < 15 ? -60 : 60);
    await page.keyboard.up('ControlOrMeta');
  });
  await page.getByRole('button', { name: 'Zoom to fit' }).click();

  // Drag the top-most note: the last duplicate sits at the bottom-right of its stack.
  await page.keyboard.press('v');
  const drag = await measure(async () => {
    await page.mouse.move(centre.x, centre.y);
    await page.mouse.down();
    for (let i = 1; i <= 40; i++) await page.mouse.move(centre.x + i * 3, centre.y + i * 2);
    await page.mouse.up();
  });

  const results = { pan, zoom, drag };
  await testInfo.attach('frame-rates', {
    body: JSON.stringify(results, null, 2),
    contentType: 'application/json',
  });
  // eslint-disable-next-line no-console -- report the measured frame rates in the test output
  console.log('Frame rates with 512 elements:', JSON.stringify(results));
  const minimum = Number(process.env.E2E_MIN_FPS ?? 50);
  for (const { fps } of [pan, zoom, drag]) expect(fps).toBeGreaterThanOrEqual(minimum);
});
