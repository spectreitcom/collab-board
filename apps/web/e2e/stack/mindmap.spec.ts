import { readFile } from 'node:fs/promises';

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

/** Page coordinates of the centre of a topic box (by title) or of one of its fold controls on the map. */
async function mapPoint(
  page: Page,
  title: string,
  part: 'topic' | 'fold-badge' | 'fold-control' = 'topic',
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
      const node = part === 'topic' ? topic : topic?.findOne(`.${part}`);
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

test('the "−" control folds a topic on the map and the fold is kept after reload', async ({
  page,
}) => {
  await openNewMindMap(page, 'Fold map');
  await writePlan(page);

  // Hovering Risks (it has a child) shows the "−" control; clicking it folds the branch and saves the view state.
  const risks = await mapPoint(page, 'Risks');
  await page.mouse.move(risks.x, risks.y);
  // The control is drawn after the hover re-render.
  await expect
    .poll(() =>
      mapPoint(page, 'Risks', 'fold-control').then(
        () => true,
        () => false,
      ),
    )
    .toBe(true);
  const control = await mapPoint(page, 'Risks', 'fold-control');
  const viewSaved = page.waitForResponse(
    (response) => response.url().endsWith('/mindmap/view') && response.request().method() === 'PUT',
  );
  await page.mouse.click(control.x, control.y);
  expect((await viewSaved).status()).toBe(204);
  await expect
    .poll(() =>
      mapPoint(page, 'Risks', 'fold-badge').then(
        () => true,
        () => false,
      ),
    )
    .toBe(true);

  await page.reload();
  await page.locator('html[data-hydrated="true"]').waitFor();
  await showOutline(page);
  await expect(treeItem(page, 'Risks')).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(() => outline(page)).toEqual(['1 Plan', '2 Goal', '2 Risks']);

  // Arrow keys skip the hidden Budget: down from Risks has nowhere to go, so Risks stays selected.
  await treeItem(page, 'Risks').locator(':scope > [data-outline-row]').click();
  await page.keyboard.press('ArrowDown');
  await expect(treeItem(page, 'Risks')).toHaveAttribute('aria-selected', 'true');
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

interface SnapshotTopic {
  id: string;
  title: string;
  parentId: string | null;
  summaryId: string | null;
  floatingPosition: { x: number; y: number } | null;
  image: { assetId: string } | null;
}
interface Snapshot {
  topics: SnapshotTopic[];
  relationships: { fromTopicId: string; toTopicId: string; label: string }[];
  boundaries: { memberIds: string[] }[];
  summaries: { memberIds: string[]; topicId: string }[];
}

/** The live map on the server (snapshot API, the caller's session). */
async function snapshot(page: Page): Promise<Snapshot> {
  const boardId = new URL(page.url()).pathname.split('/boards/')[1]!;
  const response = await page.request.get(`/api/v1/boards/${boardId}/mindmap`);
  expect(response.ok()).toBe(true);
  return (await response.json()) as Snapshot;
}

const topicId = (map: Snapshot, title: string) => {
  const topic = map.topics.find((t) => t.title === title);
  if (!topic) throw new Error(`No topic "${title}" on the server`);
  return topic.id;
};

type PageRect = { x: number; y: number; width: number; height: number };

/**
 * Page geometry of the map's structure objects: the client rects of every Konva node matching `selector` (e.g.
 * `.boundary-outline`), with the texts of `.relationship-label` / `.boundary-title` chips, and for relationship curves
 * (`.relationship-line`) a page point on the curve near its middle where it takes clicks.
 */
function structureNodes(
  page: Page,
  selector: string,
): Promise<{ rect: PageRect; text: string; middle: { x: number; y: number } | null }[]> {
  return page.evaluate((selector) => {
    interface KonvaNode {
      getClientRect(): PageRect;
      getAbsoluteTransform(): { point(p: { x: number; y: number }): { x: number; y: number } };
      getClassName(): string;
      text?: () => string;
      points?: () => number[];
    }
    interface KonvaStage {
      container(): HTMLElement;
      find(selector: string): KonvaNode[];
      getIntersection(point: { x: number; y: number }): unknown;
    }
    const konva = (window as unknown as { Konva?: { stages: KonvaStage[] } }).Konva;
    const stage = konva?.stages.find((s) => s.container().isConnected);
    if (!stage) return [];
    const bounds = stage.container().getBoundingClientRect();
    return stage.find(selector).map((node) => {
      const rect = node.getClientRect();
      let middle: { x: number; y: number } | null = null;
      const p = node.getClassName() === 'Arrow' ? node.points?.() : undefined;
      if (p && p.length === 8) {
        // The point of the cubic Bézier nearest to t = 0.5 that the curve itself takes clicks at (the control handles
        // of a selected relationship may cover the middle of a short curve).
        const at = (t: number) => {
          const u = 1 - t;
          const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
          return node.getAbsoluteTransform().point({
            x: a * p[0]! + b * p[2]! + c * p[4]! + d * p[6]!,
            y: a * p[1]! + b * p[3]! + c * p[5]! + d * p[7]!,
          });
        };
        for (const t of [0.5, 0.45, 0.55, 0.4, 0.6, 0.35, 0.65, 0.3, 0.7, 0.25, 0.75]) {
          const point = at(t);
          if (stage.getIntersection(point) === node) {
            middle = { x: bounds.x + point.x, y: bounds.y + point.y };
            break;
          }
        }
      }
      return {
        rect: {
          x: bounds.x + rect.x,
          y: bounds.y + rect.y,
          width: rect.width,
          height: rect.height,
        },
        text: node.getClassName() === 'Text' ? (node.text?.() ?? '') : '',
        middle,
      };
    });
  }, selector);
}

/** Page rect of a topic box (by title) on the map. */
async function topicRect(page: Page, title: string): Promise<PageRect> {
  const rect = await page.evaluate((title) => {
    interface KonvaNode {
      getClientRect(): PageRect;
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
    // The box itself (the group also holds the add handle of a selected topic).
    const shape = topic?.find('.topic-shape')[0] ?? topic;
    if (!stage || !shape) return null;
    const r = shape.getClientRect();
    const bounds = stage.container().getBoundingClientRect();
    return { x: bounds.x + r.x, y: bounds.y + r.y, width: r.width, height: r.height };
  }, title);
  if (!rect) throw new Error(`No topic "${title}" on the map`);
  return rect;
}

const contains = (outer: PageRect, inner: PageRect) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height;

/** Drags the topic titled `title` on the map to the page point `to` (past the drag threshold first). */
async function dragTopic(page: Page, title: string, to: { x: number; y: number }) {
  const from = await mapPoint(page, title);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 10, from.y + 10, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
}

/** Writes Plan → Goal → (One, Two) from the keyboard, starting with the central topic selected. */
async function writeSiblings(page: Page) {
  await page.keyboard.type('Plan');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Goal');
  await page.keyboard.press('Tab');
  await page.keyboard.type('One');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Two');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
}

/** Selects `first`, then Shift + clicks `second` on the map. */
async function selectTwo(page: Page, first: string, second: string) {
  const a = await mapPoint(page, first);
  await page.mouse.click(a.x, a.y);
  const b = await mapPoint(page, second);
  await page.keyboard.down('Shift');
  await page.mouse.click(b.x, b.y);
  await page.keyboard.up('Shift');
}

test('a labelled relationship between two topics is kept after reload', async ({ page }) => {
  await openNewMindMap(page, 'Relationship map');
  await writePlan(page);

  // Mod + R (reload in the browser) starts the tool from the selected topic; a click on the other topic connects it.
  const goal = await mapPoint(page, 'Goal');
  await page.mouse.click(goal.x, goal.y);
  await page.keyboard.press('ControlOrMeta+r');
  const structure = page.getByRole('toolbar', { name: 'Structure' });
  await expect(structure.getByRole('button', { name: 'Relationship' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const budget = await mapPoint(page, 'Budget');
  await page.mouse.click(budget.x, budget.y);
  await expect(structure.getByRole('button', { name: 'Relationship' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect.poll(async () => (await structureNodes(page, '.relationship-line')).length).toBe(1);

  // A double click on the curve opens the label editor (waiting until the curve takes clicks: Konva redraws its hit
  // canvas a frame after the line appears).
  await expect
    .poll(async () => (await structureNodes(page, '.relationship-line'))[0]?.middle ?? null)
    .not.toBeNull();
  const [curve] = await structureNodes(page, '.relationship-line');
  await page.mouse.dblclick(curve!.middle!.x, curve!.middle!.y);
  const label = page.getByRole('textbox', { name: 'Relationship label' });
  await expect(label).toBeFocused();
  await page.keyboard.type('depends on');
  await page.keyboard.press('Enter');
  await expect(label).toHaveCount(0);
  await expect
    .poll(async () => (await structureNodes(page, '.relationship-label')).map((n) => n.text))
    .toEqual(['depends on']);
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');

  // The server state is read until it shows the saved label ("saved" can precede the response being applied).
  await expect(async () => {
    const map = await snapshot(page);
    expect(map.relationships).toEqual([
      expect.objectContaining({
        fromTopicId: topicId(map, 'Goal'),
        toTopicId: topicId(map, 'Budget'),
        label: 'depends on',
      }),
    ]);
  }).toPass();

  await page.reload();
  await page.locator('html[data-hydrated="true"]').waitFor();
  await expect
    .poll(async () => (await structureNodes(page, '.relationship-label')).map((n) => n.text))
    .toEqual(['depends on']);
  await showOutline(page);
  // Relationships are not listed in the outline.
  await expect.poll(() => outline(page)).toEqual(PLAN);
});

test('a boundary takes in a sibling added inside it and drops the one dragged away', async ({
  page,
}) => {
  await openNewMindMap(page, 'Boundary map');
  await writeSiblings(page);

  await selectTwo(page, 'One', 'Two');
  await page.keyboard.press('ControlOrMeta+Shift+b');
  await expect.poll(async () => (await structureNodes(page, '.boundary-outline')).length).toBe(1);
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
  await expect(async () => {
    const map = await snapshot(page);
    expect(map.boundaries.map((b) => b.memberIds)).toEqual([
      [topicId(map, 'One'), topicId(map, 'Two')],
    ]);
  }).toPass();
  let [boundary] = await structureNodes(page, '.boundary-outline');
  expect(contains(boundary!.rect, await topicRect(page, 'One'))).toBe(true);
  expect(contains(boundary!.rect, await topicRect(page, 'Two'))).toBe(true);

  // Enter on One adds a sibling between the members: it joins the boundary.
  const one = await mapPoint(page, 'One');
  await page.mouse.click(one.x, one.y);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Topic title' })).toBeFocused();
  await page.keyboard.type('Middle');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
  await expect(async () => {
    const map = await snapshot(page);
    expect(map.boundaries.map((b) => b.memberIds)).toEqual([
      [topicId(map, 'One'), topicId(map, 'Middle'), topicId(map, 'Two')],
    ]);
  }).toPass();

  // Drag Two onto the central topic: it leaves the boundary, which now covers One and Middle.
  await dragTopic(page, 'Two', await mapPoint(page, 'Plan'));
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
  await showOutline(page);
  await expect
    .poll(() => outline(page))
    .toEqual(['1 Plan', '2 Goal', '3 One', '3 Middle', '2 Two']);
  await showMap(page);
  await expect
    .poll(async () => {
      const [outlined] = await structureNodes(page, '.boundary-outline');
      return outlined
        ? [
            contains(outlined.rect, await topicRect(page, 'One')),
            contains(outlined.rect, await topicRect(page, 'Middle')),
            contains(outlined.rect, await topicRect(page, 'Two')),
          ]
        : null;
    })
    .toEqual([true, true, false]);
  await expect(async () => {
    const map = await snapshot(page);
    expect(map.boundaries.map((b) => b.memberIds)).toEqual([
      [topicId(map, 'One'), topicId(map, 'Middle')],
    ]);
  }).toPass();

  await page.reload();
  await page.locator('html[data-hydrated="true"]').waitFor();
  await expect.poll(async () => (await structureNodes(page, '.boundary-outline')).length).toBe(1);
  [boundary] = await structureNodes(page, '.boundary-outline');
  expect(contains(boundary!.rect, await topicRect(page, 'One'))).toBe(true);
  expect(contains(boundary!.rect, await topicRect(page, 'Two'))).toBe(false);
});

test('a summary topic with a child is kept after reload', async ({ page }) => {
  await openNewMindMap(page, 'Summary map');
  await writeSiblings(page);

  // Mod + ] (forward in macOS browsers) adds the summary and starts editing its topic.
  await selectTwo(page, 'One', 'Two');
  await page.keyboard.press('ControlOrMeta+]');
  await expect(page.getByRole('textbox', { name: 'Topic title' })).toBeFocused();
  await page.keyboard.type('Total');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Detail');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
  await expect.poll(async () => (await structureNodes(page, '.summary-bracket')).length).toBe(1);

  const expected = ['1 Plan', '2 Goal', '3 One', '3 Two', '3 Σ Total', '4 Detail'];
  await showOutline(page);
  await expect.poll(() => outline(page)).toEqual(expected);
  await expect(async () => {
    const map = await snapshot(page);
    const total = map.topics.find((t) => t.title === 'Total');
    expect(total?.summaryId).toBeTruthy();
    expect(map.summaries).toEqual([
      expect.objectContaining({
        memberIds: [topicId(map, 'One'), topicId(map, 'Two')],
        topicId: total!.id,
      }),
    ]);
    expect(map.topics.find((t) => t.title === 'Detail')?.parentId).toBe(total!.id);
  }).toPass();

  await page.reload();
  await page.locator('html[data-hydrated="true"]').waitFor();
  await expect.poll(async () => (await structureNodes(page, '.summary-bracket')).length).toBe(1);
  await showOutline(page);
  await expect.poll(() => outline(page)).toEqual(expected);
});

test('a double click on empty canvas adds a floating topic, dragged onto the root it becomes a child', async ({
  page,
}) => {
  await openNewMindMap(page, 'Floating map');
  await page.keyboard.type('Plan');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');

  const plan = await topicRect(page, 'Plan');
  await page.mouse.dblclick(plan.x + plan.width / 2, plan.y + plan.height + 220);
  await expect(page.getByRole('textbox', { name: 'Topic title' })).toBeFocused();
  await page.keyboard.type('Idea');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
  await expect(async () => {
    const idea = (await snapshot(page)).topics.find((t) => t.title === 'Idea');
    expect(idea?.parentId).toBeNull();
    expect(idea?.floatingPosition).toBeTruthy();
  }).toPass();

  await showOutline(page);
  await expect.poll(() => outline(page)).toEqual(['1 Plan', '1 Idea']);
  await expect(page.getByRole('group', { name: 'Floating topics' })).toBeVisible();

  // Dragged onto the central topic, the floating topic is attached as its child.
  await showMap(page);
  await dragTopic(page, 'Idea', await mapPoint(page, 'Plan'));
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
  await showOutline(page);
  await expect.poll(() => outline(page)).toEqual(['1 Plan', '2 Idea']);
  await expect(page.getByRole('group', { name: 'Floating topics' })).toHaveCount(0);
  await expect(async () => {
    const map = await snapshot(page);
    const attached = map.topics.find((t) => t.title === 'Idea');
    expect(attached?.parentId).toBe(topicId(map, 'Plan'));
    expect(attached?.floatingPosition).toBeNull();
  }).toPass();

  await page.reload();
  await page.locator('html[data-hydrated="true"]').waitFor();
  await showOutline(page);
  await expect.poll(() => outline(page)).toEqual(['1 Plan', '2 Idea']);
});

test('whiteboard still opens canvas editor', async ({ page }) => {
  await register(page, uniqueEmail('whiteboard'), 'Whiteboard User');
  await createWorkspace(page, 'Whiteboard team');
  await createBoard(page, 'Plain whiteboard');
  await expect(page.getByTestId('board-canvas').locator('canvas').first()).toBeVisible();
  await expect(page.getByTestId('mindmap-canvas')).toHaveCount(0);
});

/*
 * MM4: clipboard, duplicate, export and focus. The clipboard tests use the real keyboard path: Mod + C / V are left to
 * the browser, which fires the copy / paste events the editor handles (headless Chromium has its own clipboard per
 * browser, so parallel workers do not share it).
 */
test.describe('views and exchange', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

  test('pasting an indented outline adds three levels under the selected topic', async ({
    page,
  }) => {
    await openNewMindMap(page, 'Pasted outline');
    await page.keyboard.type('Trip');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');

    await page.evaluate(() =>
      navigator.clipboard.writeText(
        ['Travel', '  Tickets', '    Train', '    Bus', '  Hotel', 'Packing'].join('\n'),
      ),
    );
    await page.keyboard.press('ControlOrMeta+v');
    await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');

    const expected = [
      '1 Trip',
      '2 Travel',
      '3 Tickets',
      '4 Train',
      '4 Bus',
      '3 Hotel',
      '2 Packing',
    ];
    await showOutline(page);
    await expect.poll(() => outline(page)).toEqual(expected);
    await expect(async () => {
      const map = await snapshot(page);
      const parentOf = (title: string) =>
        map.topics.find((t) => t.id === map.topics.find((c) => c.title === title)?.parentId)?.title;
      expect(['Travel', 'Tickets', 'Train', 'Bus', 'Hotel', 'Packing'].map(parentOf)).toEqual([
        'Trip',
        'Travel',
        'Tickets',
        'Tickets',
        'Travel',
        'Trip',
      ]);
    }).toPass();

    // One paste is one undo step.
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => outline(page)).toEqual(['1 Trip']);
  });

  test('a branch copied on one map is pasted on another with its boundary', async ({ page }) => {
    const { workspaceId } = await openNewMindMap(page, 'Source map');
    await writePlan(page);
    // A boundary around Budget travels only in the mind-map clipboard type, not in the Markdown text.
    await page.mouse.click((await mapPoint(page, 'Budget')).x, (await mapPoint(page, 'Budget')).y);
    await page.keyboard.press('ControlOrMeta+Shift+b');
    await expect.poll(async () => (await structureNodes(page, '.boundary-outline')).length).toBe(1);
    await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');

    const risks = await mapPoint(page, 'Risks');
    await page.mouse.click(risks.x, risks.y);
    await page.keyboard.press('ControlOrMeta+c');
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toContain('Budget');

    await open(page, `/workspaces/${workspaceId}`);
    await createMindMap(page, 'Target map');
    await page.keyboard.press('ControlOrMeta+v');
    await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
    await showOutline(page);
    await expect.poll(() => outline(page)).toEqual(['1 Central Topic', '2 Risks', '3 Budget']);
    await expect(async () => {
      const map = await snapshot(page);
      expect(map.boundaries.map((b) => b.memberIds)).toEqual([[topicId(map, 'Budget')]]);
      expect(map.topics.find((t) => t.title === 'Risks')?.parentId).toBe(
        topicId(map, 'Central Topic'),
      );
    }).toPass();

    await page.reload();
    await page.locator('html[data-hydrated="true"]').waitFor();
    await expect.poll(async () => (await structureNodes(page, '.boundary-outline')).length).toBe(1);
  });

  test('a pasted image is kept on the same map and dropped with a notice on another one', async ({
    page,
  }) => {
    const { workspaceId } = await openNewMindMap(page, 'Image source');
    await page.keyboard.type('Pictures');
    await page.keyboard.press('Tab');
    await page.keyboard.type('Photo');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
    await page.getByRole('button', { name: 'Side panel' }).click();
    await page
      .getByRole('complementary', { name: 'Topic panel' })
      .getByLabel('Image file')
      .setInputFiles({
        name: 'diagram.png',
        mimeType: 'image/png',
        buffer: Buffer.from(PNG_BASE64, 'base64'),
      });
    await expect.poll(() => topicNodeCount(page, 'Photo', '.topic-image')).toBe(1);
    await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');

    // Same map: Mod + D keeps the image (the asset belongs to this board). The click brings the keyboard back from
    // the side panel to the map.
    const photo = await mapPoint(page, 'Photo');
    await page.mouse.click(photo.x, photo.y);
    await page.keyboard.press('ControlOrMeta+c');
    await page.keyboard.press('ControlOrMeta+d');
    await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
    await expect(async () => {
      const map = await snapshot(page);
      expect(map.topics.filter((t) => t.title === 'Photo' && t.image !== null)).toHaveLength(2);
    }).toPass();

    // Another map: the copy arrives without the image, and the user is told.
    await open(page, `/workspaces/${workspaceId}`);
    await createMindMap(page, 'Image target');
    await page.keyboard.press('ControlOrMeta+v');
    await expect(page.getByTestId('history-notice')).toContainText('Images were not copied');
    await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
    await expect(async () => {
      const map = await snapshot(page);
      const photo = map.topics.find((t) => t.title === 'Photo');
      expect(photo?.parentId).toBe(topicId(map, 'Central Topic'));
      expect(photo?.image).toBeNull();
    }).toPass();
  });

  test('cut, paste, duplicate and the context menu copy and paste topics', async ({ page }) => {
    await openNewMindMap(page, 'Clipboard map');
    await writePlan(page);
    const click = async (title: string, button: 'left' | 'right' = 'left') => {
      const point = await mapPoint(page, title);
      await page.mouse.click(point.x, point.y, { button });
    };
    const saved = async (expected: string[]) => {
      await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
      await expect.poll(() => serverTitles(page, boardId)).toEqual([...expected].sort());
    };
    const boardId = new URL(page.url()).pathname.split('/boards/')[1]!;

    // Mod + X moves Budget to the clipboard; Mod + V on Goal puts it back there.
    await click('Budget');
    await page.keyboard.press('ControlOrMeta+x');
    await saved(['Plan', 'Goal', 'Risks']);
    await click('Goal');
    await page.keyboard.press('ControlOrMeta+v');
    await saved(['Plan', 'Goal', 'Risks', 'Budget']);

    // The context menu's Copy and Paste (execCommand and the async Clipboard API).
    await click('Risks', 'right');
    const menu = page.getByRole('menu', { name: 'Topic actions' });
    await menu.getByRole('menuitem', { name: 'Copy' }).click();
    await expect(menu).toBeHidden();
    await click('Goal', 'right');
    await menu.getByRole('menuitem', { name: 'Paste' }).click();
    await saved(['Plan', 'Goal', 'Risks', 'Budget', 'Risks']);

    // Mod + D duplicates Budget right after it.
    await click('Budget');
    await page.keyboard.press('ControlOrMeta+d');
    await saved(['Plan', 'Goal', 'Risks', 'Budget', 'Risks', 'Budget']);
    expect(new URL(page.url()).pathname).toBe(`/boards/${boardId}`);

    await showOutline(page);
    await expect
      .poll(() => outline(page))
      .toEqual(['1 Plan', '2 Goal', '3 Budget', '3 Budget', '3 Risks', '2 Risks']);
    await page.reload();
    await page.locator('html[data-hydrated="true"]').waitFor();
    await showOutline(page);
    await expect
      .poll(() => outline(page))
      .toEqual(['1 Plan', '2 Goal', '3 Budget', '3 Budget', '3 Risks', '2 Risks']);
  });
});

test('duplicating a mind map copies its topics', async ({ page }) => {
  const { url } = await openNewMindMap(page, 'Original map');
  await writePlan(page);
  const sourceId = new URL(url).pathname.split('/boards/')[1]!;
  await expect
    .poll(() => serverTitles(page, sourceId))
    .toEqual(['Budget', 'Goal', 'Plan', 'Risks']);

  await page.getByRole('link', { name: 'Board settings' }).click();
  await page.getByRole('button', { name: 'Duplicate' }).click();
  await expect(page).not.toHaveURL(new RegExp(`/boards/${sourceId}`));
  await expect(page).toHaveURL(/\/boards\/[^/]+$/);
  await page.locator('html[data-hydrated="true"]').waitFor();
  const copyId = new URL(page.url()).pathname.split('/boards/')[1]!;
  expect(copyId).not.toBe(sourceId);

  await expect(page.getByTestId('mindmap-canvas').locator('canvas').first()).toBeVisible();
  await showOutline(page);
  await expect.poll(() => outline(page)).toEqual(PLAN);
  await expect.poll(() => serverTitles(page, copyId)).toEqual(['Budget', 'Goal', 'Plan', 'Risks']);

  // The copy is independent: editing it leaves the original as it was.
  await treeItem(page, 'Goal').locator(':scope > [data-outline-row]').click();
  await page.keyboard.press('Delete');
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
  await expect.poll(() => serverTitles(page, copyId)).toEqual(['Budget', 'Plan', 'Risks']);
  await expect
    .poll(() => serverTitles(page, sourceId))
    .toEqual(['Budget', 'Goal', 'Plan', 'Risks']);
});

test('exports the map as Markdown', async ({ page }) => {
  await openNewMindMap(page, 'Exported map');
  // The central topic keeps its default title; Tab adds a child.
  await page.keyboard.press('Tab');
  await page.keyboard.type('Goal');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Step');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');

  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Export…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Export' });
  await dialog.getByRole('radio', { name: 'Markdown' }).check();
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download Markdown' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('Exported map.md');
  const markdown = await readFile(await file.path(), 'utf8');
  expect(markdown).toContain('# Central Topic');
  expect(markdown).toContain('## Goal');
  expect(markdown).toContain('### Step');
  await expect(dialog).toBeHidden();

  // PNG of the same map: a real image of the drawn map.
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Export…' }).click();
  await dialog.getByRole('radio', { name: 'PNG' }).check();
  await dialog.getByLabel('Resolution').selectOption('2');
  const image = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download PNG' }).click();
  const pngFile = await image;
  expect(pngFile.suggestedFilename()).toBe('Exported map.png');
  const png = await readFile(await pngFile.path());
  expect(png.subarray(1, 4).toString('ascii')).toBe('PNG');
  const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  // Three topics in a row at 2×: wider than tall, and at least the topics' size.
  expect(width).toBeGreaterThan(height);
  expect(height).toBeGreaterThan(100);
});

test('focus on a branch shows the breadcrumb and Escape returns to the whole map', async ({
  page,
}) => {
  await openNewMindMap(page, 'Focused map');
  await writePlan(page);

  const risks = await mapPoint(page, 'Risks');
  await page.mouse.click(risks.x, risks.y);
  await page.keyboard.press('ControlOrMeta+Shift+f');
  const path = page.getByRole('navigation', { name: 'Focus path' });
  await expect(path).toBeVisible();
  await expect(path.getByRole('listitem')).toHaveText(['Plan', 'Risks']);
  await expect(path.getByRole('button', { name: 'Risks' })).toHaveAttribute(
    'aria-current',
    'location',
  );
  // Only the focused branch is drawn.
  await expect.poll(() => topicNodeCount(page, 'Goal', '.topic-shape')).toBe(-1);
  await expect.poll(() => topicNodeCount(page, 'Budget', '.topic-shape')).toBe(1);

  // Enter on the focus topic adds a child, not a sibling outside the focus.
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Topic title' })).toBeFocused();
  await page.keyboard.type('Delay');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');

  // Zen hides the toolbar and the breadcrumb; the first Escape leaves zen, the next one the focus.
  await page.keyboard.press('ControlOrMeta+Shift+.');
  await expect(page.getByRole('link', { name: 'Board settings' })).toBeHidden();
  await expect(path).toHaveCount(0);
  // Moving the pointer to the top edge shows the Exit zen button.
  await page.mouse.move(300, 200);
  await page.mouse.move(300, 3, { steps: 5 });
  await expect(page.getByRole('button', { name: 'Exit zen' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: 'Board settings' })).toBeVisible();
  await expect(path).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(path).toHaveCount(0);
  await expect.poll(() => topicNodeCount(page, 'Goal', '.topic-shape')).toBe(1);
  await showOutline(page);
  await expect
    .poll(() => outline(page))
    .toEqual(['1 Plan', '2 Goal', '2 Risks', '3 Budget', '3 Delay']);
});
