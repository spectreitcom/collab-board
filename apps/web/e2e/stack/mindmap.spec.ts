import { expect, type Page, test } from '@playwright/test';

import { createBoard, createWorkspace, login, open, register, uniqueEmail } from './helpers';

/*
 * Mind map boards (spec "Mind maps", ADR-020). The map is drawn on a Konva stage, so structure assertions use the
 * outline view (a DOM tree with the same topics); pointer gestures on the map locate topics through the Konva stage.
 */

async function createMindMap(page: Page, name: string): Promise<string> {
  await page.getByRole('button', { name: 'New board' }).click();
  const dialog = page.getByRole('dialog', { name: 'New board' });
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByLabel('Type').selectOption({ label: 'Mind map' });
  await dialog.getByRole('button', { name: 'Create board' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(page.getByTestId('mindmap-canvas').locator('canvas').first()).toBeVisible();
  return page.url();
}

async function showOutline(page: Page) {
  await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Outline' }).click();
  await expect(page.getByRole('tree', { name: 'Outline' })).toBeVisible();
}

async function showMap(page: Page) {
  await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Map' }).click();
  await expect(page.getByTestId('mindmap-canvas').locator('canvas').first()).toBeVisible();
}

/** The outline as `level title` lines in tree order, e.g. `['1 Plan', '2 Goal']`. */
async function outline(page: Page): Promise<string[]> {
  return page
    .getByRole('tree', { name: 'Outline' })
    .getByRole('treeitem')
    .evaluateAll((items) =>
      items.map((item) => {
        const title = item.querySelector(':scope > [data-outline-row] span[id]')?.textContent;
        return `${item.getAttribute('aria-level')} ${title ?? ''}`;
      }),
    );
}

/** Number of editor queues in IndexedDB (unsaved work of open or closed editors). */
function queuedEditors(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const request = indexedDB.open('board-mindmaps');
        request.onerror = () => reject(request.error ?? new Error('IndexedDB failed'));
        request.onsuccess = () => {
          const db = request.result;
          const count = db.transaction('queues').objectStore('queues').count();
          count.onsuccess = () => {
            db.close();
            resolve(count.result);
          };
          count.onerror = () => reject(count.error ?? new Error('IndexedDB failed'));
        };
      }),
  );
}

/** Titles of the live topics on the server (snapshot API, the caller's session). */
async function serverTitles(page: Page, boardId: string): Promise<string[]> {
  const response = await page.request.get(`/api/v1/boards/${boardId}/mindmap`);
  expect(response.ok()).toBe(true);
  const body = (await response.json()) as { topics: { title: string }[] };
  return body.topics.map((topic) => topic.title).sort();
}

const treeItem = (page: Page, title: string) =>
  page.getByRole('tree', { name: 'Outline' }).getByRole('treeitem', { name: title, exact: true });

/** Page coordinates of the centre of a topic box (by title) or of its fold badge on the map. */
async function mapPoint(
  page: Page,
  title: string,
  part: 'topic' | 'fold-badge' = 'topic',
): Promise<{ x: number; y: number }> {
  const point = await page.evaluate(
    ({ title, part }) => {
      interface KonvaNode {
        name(): string;
        getClientRect(): { x: number; y: number; width: number; height: number };
        find(selector: string): KonvaNode[];
        findOne(selector: string): KonvaNode | undefined;
        getClassName(): string;
        text?: () => string;
      }
      interface KonvaStage extends KonvaNode {
        container(): HTMLElement;
      }
      const konva = (window as unknown as { Konva?: { stages: KonvaStage[] } }).Konva;
      const stage = konva?.stages.find((s) => s.container().isConnected);
      if (!stage) return null;
      const topic = stage
        .find('.topic')
        .find((group) =>
          group
            .find('Text')
            .some((text) => text.getClassName() === 'Text' && text.text?.() === title),
        );
      const node = part === 'topic' ? topic : topic?.findOne('.fold-badge');
      if (!node) return null;
      const rect = node.getClientRect();
      const bounds = stage.container().getBoundingClientRect();
      return { x: bounds.x + rect.x + rect.width / 2, y: bounds.y + rect.y + rect.height / 2 };
    },
    { title, part },
  );
  if (!point) throw new Error(`No ${part} for "${title}" on the map`);
  return point;
}

/** Number of Konva nodes matching `selector` (e.g. `.marker-priority-1`) inside the topic titled `title` on the map. */
function topicNodeCount(page: Page, title: string, selector: string): Promise<number> {
  return page.evaluate(
    ({ title, selector }) => {
      interface KonvaNode {
        find(selector: string): KonvaNode[];
        getClassName(): string;
        text?: () => string;
      }
      interface KonvaStage extends KonvaNode {
        container(): HTMLElement;
      }
      const konva = (window as unknown as { Konva?: { stages: KonvaStage[] } }).Konva;
      const stage = konva?.stages.find((s) => s.container().isConnected);
      const topic = stage
        ?.find('.topic')
        .find((group) =>
          group
            .find('Text')
            .some((text) => text.getClassName() === 'Text' && text.text?.() === title),
        );
      return topic ? topic.find(selector).length : -1;
    },
    { title, selector },
  );
}

/** 3×2 PNG. */
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEklEQVR4nGP4z8DAwMDAwMDAAAD/BwECN0aUAAAAAElFTkSuQmCC';

/** Writes Plan → (Goal, Risks → Budget) from the keyboard, starting with the central topic selected. */
async function writePlan(page: Page) {
  await page.keyboard.type('Plan');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Goal');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Risks');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Budget');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
}

const PLAN = ['1 Plan', '2 Goal', '2 Risks', '3 Budget'];

async function openNewMindMap(page: Page, name: string) {
  const email = await register(page, uniqueEmail('mindmap'), 'Mind Mapper');
  const workspaceId = await createWorkspace(page, 'Mind map team');
  const url = await createMindMap(page, name);
  return { email, workspaceId, url };
}

test('writes a map from the keyboard', async ({ page }) => {
  await openNewMindMap(page, 'Keyboard map');
  await writePlan(page);

  await showOutline(page);
  await expect.poll(() => outline(page)).toEqual(PLAN);

  await page.reload();
  await page.locator('html[data-hydrated="true"]').waitFor();
  await showOutline(page);
  await expect.poll(() => outline(page)).toEqual(PLAN);
});

test('polish characters start editing', async ({ page }) => {
  await openNewMindMap(page, 'Polish map');
  // The central topic is selected: a printable character replaces its title. `keyboard.type` sends characters
  // outside the US layout as bare text input without any keydown, unlike a real Polish keyboard, so the keys are
  // sent through CDP as a keyboard with these characters does (keydown with `key: 'ą'` and its text).
  const cdp = await page.context().newCDPSession(page);
  for (const [key, code] of [
    ['ą', 'KeyA'],
    ['ś', 'KeyS'],
    ['ć', 'KeyC'],
  ] as const) {
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, text: key });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code });
  }
  await cdp.detach();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
  await showOutline(page);
  await expect.poll(() => outline(page)).toEqual(['1 ąść']);
});

test('drag and drop reparents a topic and the fold badge unfolds it', async ({ page }) => {
  await openNewMindMap(page, 'Pointer map');
  await writePlan(page);

  // Drag Budget onto Goal: it becomes Goal's child.
  const from = await mapPoint(page, 'Budget');
  const to = await mapPoint(page, 'Goal');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 10, from.y + 10, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 10 });
  await page.mouse.up();
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
  await showOutline(page);
  await expect.poll(() => outline(page)).toEqual(['1 Plan', '2 Goal', '3 Budget', '2 Risks']);

  // Fold Goal from the keyboard, then unfold it with the badge on the map.
  await treeItem(page, 'Goal').locator(':scope > [data-outline-row]').click();
  await page.keyboard.press('ControlOrMeta+/');
  await expect(treeItem(page, 'Goal')).toHaveAttribute('aria-expanded', 'false');
  await showMap(page);
  const badge = await mapPoint(page, 'Goal', 'fold-badge');
  await page.mouse.click(badge.x, badge.y);
  await showOutline(page);
  await expect(treeItem(page, 'Goal')).toHaveAttribute('aria-expanded', 'true');
  await expect.poll(() => outline(page)).toEqual(['1 Plan', '2 Goal', '3 Budget', '2 Risks']);
});

test('edits made offline are saved after closing the tab and reopening the map', async ({
  page,
  context,
  browser,
}) => {
  const { email, url } = await openNewMindMap(page, 'Offline map');
  await page.keyboard.type('Trip');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');

  await context.setOffline(true);
  await page.keyboard.press('Tab');
  await page.keyboard.type('Tickets');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Hotel');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Packing');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('save-status')).toHaveText(
    /Offline – changes kept on this device/,
    { timeout: 15_000 },
  );
  await page.close();

  await context.setOffline(false);
  const reopened = await context.newPage();
  await open(reopened, url);
  // The reopened editor adopts the queue: the topics appear on top of the server snapshot, and the queue is removed
  // once the server acknowledged them (the save state is "Saved" right after mounting, so it proves nothing alone).
  await showOutline(reopened);
  await expect
    .poll(() => outline(reopened), { timeout: 15_000 })
    .toEqual(['1 Trip', '2 Tickets', '2 Hotel', '2 Packing']);
  await expect.poll(() => queuedEditors(reopened), { timeout: 15_000 }).toBe(0);
  await expect(reopened.getByTestId('save-status')).toHaveText('Saved');

  const otherContext = await browser.newContext();
  const other = await otherContext.newPage();
  await login(other, email);
  await expect(other).toHaveURL(/\/dashboard$/);
  await open(other, new URL(url).pathname);
  await showOutline(other);
  await expect.poll(() => outline(other)).toEqual(['1 Trip', '2 Tickets', '2 Hotel', '2 Packing']);
  await otherContext.close();
});

test('viewer can fold but not edit', async ({ page, browser }) => {
  const { workspaceId, url } = await openNewMindMap(page, 'Shared map');
  await writePlan(page);

  const viewerContext = await browser.newContext();
  const viewer = await viewerContext.newPage();
  const viewerEmail = await register(viewer, uniqueEmail('viewer'), 'Vera');
  await open(page, `/workspaces/${workspaceId}/members`);
  await page.getByLabel('Email').fill(viewerEmail);
  await page.getByRole('button', { name: 'Create invite link' }).click();
  const link = await page.getByRole('textbox', { name: 'Invitation link' }).inputValue();
  await open(viewer, new URL(link).pathname);
  await viewer.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(viewer.getByRole('heading', { level: 1, name: 'Mind map team' })).toBeVisible();

  // Workspace members can only view by default.
  await open(viewer, new URL(url).pathname);
  await expect(viewer.getByText('View only')).toBeVisible();
  await showOutline(viewer);
  await expect.poll(() => outline(viewer)).toEqual(PLAN);

  const boardId = new URL(url).pathname.split('/boards/')[1]!;
  const operations: string[] = [];
  viewer.on('request', (request) => {
    if (request.url().includes('/mindmap/operations')) operations.push(request.method());
  });

  // Tab (add a child), typing and Enter (add a sibling) do nothing for a viewer.
  await treeItem(viewer, 'Risks').locator(':scope > [data-outline-row]').click();
  await viewer.keyboard.press('Tab');
  await viewer.keyboard.type('x');
  await viewer.keyboard.press('Enter');
  await expect(viewer.getByRole('tree', { name: 'Outline' }).locator('textarea')).toHaveCount(0);
  await expect.poll(() => outline(viewer)).toEqual(PLAN);

  // Folding is per user and allowed for viewers: it is saved as the viewer's view state. That round trip also shows
  // the editor's keyboard and saving work, so no operation was sent for the keys above.
  await treeItem(viewer, 'Risks').locator(':scope > [data-outline-row]').click();
  const viewSaved = viewer.waitForResponse(
    (response) => response.url().endsWith('/mindmap/view') && response.request().method() === 'PUT',
  );
  await viewer.keyboard.press('ControlOrMeta+/');
  expect((await viewSaved).status()).toBe(204);
  await expect(treeItem(viewer, 'Risks')).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(() => outline(viewer)).toEqual(['1 Plan', '2 Goal', '2 Risks']);
  expect(operations).toEqual([]);
  expect(await serverTitles(viewer, boardId)).toEqual(['Budget', 'Goal', 'Plan', 'Risks']);

  // The owner's map stays unfolded.
  await open(page, new URL(url).pathname);
  await showOutline(page);
  await expect.poll(() => outline(page)).toEqual(PLAN);
  await viewerContext.close();
});

test('content shortcuts, a Markdown note and the theme are kept after reload', async ({ page }) => {
  await openNewMindMap(page, 'Content map');
  await page.keyboard.type('Plan');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
  const panel = page.getByRole('complementary', { name: 'Topic panel' });

  // Mod + 1 (Chrome: first tab), Mod + L (address bar) and Mod + K (search) reach the page.
  await page.keyboard.press('ControlOrMeta+1');
  await expect.poll(() => topicNodeCount(page, 'Plan', '.marker-priority-1')).toBe(1);
  await page.keyboard.press('ControlOrMeta+l');
  const labels = panel.getByRole('dialog', { name: 'Labels' });
  await expect(labels).toBeVisible();
  await labels.getByLabel('New label').fill('Urgent');
  await labels.getByLabel('New label').press('Enter');
  await labels.getByRole('button', { name: 'Close' }).click();
  await page.keyboard.press('ControlOrMeta+k');
  const link = panel.getByRole('dialog', { name: 'Hyperlink' });
  await expect(link).toBeVisible();
  await link.getByRole('button', { name: 'Close' }).click();

  // Mod + Shift + Enter opens the note, focused.
  await page.keyboard.press('ControlOrMeta+Shift+Enter');
  const note = panel.getByRole('textbox', { name: 'Note' });
  await expect(note).toBeFocused();
  await page.keyboard.type('Some **bold** words');
  await panel.getByRole('tab', { name: 'Preview' }).click();
  await expect(panel.locator('strong', { hasText: 'bold' })).toBeVisible();

  await page.getByLabel('Theme', { exact: true }).selectOption('dark');
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');

  await page.reload();
  await page.locator('html[data-hydrated="true"]').waitFor();
  await expect(page.getByLabel('Theme', { exact: true })).toHaveValue('dark');
  await expect.poll(() => topicNodeCount(page, 'Plan', '.marker-priority-1')).toBe(1);
  await page.keyboard.press('ControlOrMeta+Shift+Enter');
  await panel.getByRole('tab', { name: 'Preview' }).click();
  await expect(panel.locator('strong', { hasText: 'bold' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Labels (1)' })).toBeVisible();

  // Mod + F searches titles, notes and labels.
  await page.keyboard.press('ControlOrMeta+f');
  const search = page.getByRole('searchbox', { name: 'Search topics' });
  await expect(search).toBeFocused();
  await search.fill('URGENT');
  await expect(page.getByRole('search').getByText('1 / 1')).toBeVisible();
});

test('an uploaded image is shown in the topic', async ({ page }) => {
  await openNewMindMap(page, 'Image map');
  await page.keyboard.type('Pictures');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');

  await page.getByRole('button', { name: 'Side panel' }).click();
  const panel = page.getByRole('complementary', { name: 'Topic panel' });
  await panel.getByLabel('Image file').setInputFiles({
    name: 'diagram.png',
    mimeType: 'image/png',
    buffer: Buffer.from(PNG_BASE64, 'base64'),
  });
  await expect(panel.getByLabel('Image width')).toBeVisible();
  await expect.poll(() => topicNodeCount(page, 'Pictures', '.topic-image')).toBe(1);
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');

  await page.reload();
  await page.locator('html[data-hydrated="true"]').waitFor();
  await expect.poll(() => topicNodeCount(page, 'Pictures', '.topic-image')).toBe(1);
});

test('map style options and a topic shape are kept after reload', async ({ page }) => {
  await openNewMindMap(page, 'Styled map');
  await writePlan(page);
  const sidePanel = page.getByRole('button', { name: 'Side panel' });
  if ((await sidePanel.getAttribute('aria-pressed')) !== 'true') await sidePanel.click();
  const panel = page.getByRole('complementary', { name: 'Topic panel' });
  await panel.getByRole('tab', { name: 'Format' }).click();

  const themes = panel.getByRole('group', { name: 'Map theme' });
  const spacing = panel.getByRole('group', { name: 'Spacing' });
  await themes.getByRole('button', { name: 'Ocean' }).click();
  await expect(themes.getByRole('button', { name: 'Ocean' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await spacing.getByRole('button', { name: 'Spacious' }).click();
  await panel.getByRole('checkbox', { name: 'Tapered branches' }).check();
  await panel.getByRole('combobox', { name: 'Background pattern' }).selectOption('DOTS');

  // Select Goal on the map and give it a hexagon.
  const goal = await mapPoint(page, 'Goal');
  await page.mouse.click(goal.x, goal.y);
  await panel.getByRole('combobox', { name: 'Shape' }).selectOption('HEXAGON');
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');

  await page.reload();
  await page.locator('html[data-hydrated="true"]').waitFor();
  await expect(page.getByLabel('Theme', { exact: true })).toHaveValue('ocean');
  await expect(themes.getByRole('button', { name: 'Ocean' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(themes.getByRole('button', { name: 'Default' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(spacing.getByRole('button', { name: 'Spacious' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(panel.getByRole('checkbox', { name: 'Tapered branches' })).toBeChecked();
  await expect(panel.getByRole('combobox', { name: 'Background pattern' })).toHaveValue('DOTS');
  const goalAfter = await mapPoint(page, 'Goal');
  await page.mouse.click(goalAfter.x, goalAfter.y);
  await expect(panel.getByRole('combobox', { name: 'Shape' })).toHaveValue('HEXAGON');
});

test('whiteboard still opens canvas editor', async ({ page }) => {
  await register(page, uniqueEmail('whiteboard'), 'Whiteboard User');
  await createWorkspace(page, 'Whiteboard team');
  await createBoard(page, 'Plain whiteboard');
  await expect(page.getByTestId('board-canvas').locator('canvas').first()).toBeVisible();
  await expect(page.getByTestId('mindmap-canvas')).toHaveCount(0);
});
