import { expect, type Page, test } from '@playwright/test';

import { createBoard, createWorkspace, open, register, uniqueEmail } from './helpers';

/* Phase 7: groups, frames, copy/paste, alignment, connector routing, minimap and shortcuts (spec 23–26). */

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
  await register(page, uniqueEmail('editor'), 'Editor User');
  await createWorkspace(page, 'Advanced');
  await createBoard(page, name);
  return { url: page.url(), at: await canvasPoint(page) };
}

async function rectangleAt(page: Page, point: { x: number; y: number }) {
  await page.keyboard.press('r');
  await page.mouse.click(point.x, point.y);
}

test('groups move together, frames carry their contents, and both persist', async ({ page }) => {
  const { url, at } = await newBoard(page, 'Structure');
  // Rectangles 160 × 120 centred on the clicks: 220–380 and 520–680, 240–360.
  await rectangleAt(page, at(300, 300));
  await rectangleAt(page, at(600, 300));

  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+g');
  await expect(items(page)).toHaveText([
    'Rectangle (in Group)',
    'Rectangle (in Group)',
    'Group (selected)',
  ]);
  // Dragging one member moves the whole group (no other element to snap to).
  await drag(page, at(300, 300), at(300, 400));
  await expect.poll(() => geometry(page, 0)).toMatchObject({ x: 220, y: 340 });
  await expect.poll(() => geometry(page, 1)).toMatchObject({ x: 520, y: 340 });

  // A click selects the group, a double click a member inside it.
  await page.mouse.click(at(300, 400).x, at(300, 400).y);
  await expect(items(page).last()).toHaveText('Group (selected)');
  await page.mouse.dblclick(at(300, 400).x, at(300, 400).y);
  await expect(items(page).first()).toHaveText('Rectangle (in Group) (selected)');

  // Escape clears the selection; select all takes the group (top-level items only).
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+a');
  await expect(items(page).last()).toHaveText('Group (selected)');
  await page.keyboard.press('Control+Shift+g');
  await expect(items(page)).toHaveText(['Rectangle (selected)', 'Rectangle (selected)']);

  // A frame drawn around the rectangles takes them in; it is drawn below them.
  await page.keyboard.press('f');
  await drag(page, at(150, 200), at(760, 560));
  await expect(items(page)).toHaveText([
    'Frame: Frame 1 (selected)',
    'Rectangle (in Frame: Frame 1)',
    'Rectangle (in Frame: Frame 1)',
  ]);

  // Rename it from the title above its top-left corner.
  await page.mouse.dblclick(at(170, 190).x, at(170, 190).y);
  const title = page.getByLabel('Frame title');
  await title.fill('Sprint');
  await title.press('Enter');
  await expect(items(page).first()).toHaveText('Frame: Sprint (selected)');

  // Dragging the frame body moves its contents.
  await drag(page, at(700, 250), at(700, 300));
  await expect.poll(() => geometry(page, 0)).toMatchObject({ x: 150, y: 250 });
  await expect.poll(() => geometry(page, 1)).toMatchObject({ y: 390 });
  await saved(page);

  await open(page, url);
  await expect(items(page)).toHaveText([
    'Frame: Sprint',
    'Rectangle (in Frame: Sprint)',
    'Rectangle (in Frame: Sprint)',
  ]);
  await expect.poll(() => geometry(page, 2)).toMatchObject({ x: 520, y: 390 });

  // Deleting the frame deletes its contents (cascade), and undo brings everything back.
  await page.mouse.click(at(700, 300).x, at(700, 300).y);
  await page.keyboard.press('Delete');
  await expect(items(page)).toHaveCount(0);
  await saved(page);
  await page.keyboard.press('Control+z');
  await expect(items(page)).toHaveCount(3);
  await saved(page);
  await open(page, url);
  await expect(items(page)).toHaveCount(3);
});

test('copies, pastes, aligns and routes connectors; shows the minimap and shortcuts', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const { url, at } = await newBoard(page, 'Arrange');
  await rectangleAt(page, at(300, 300));
  await rectangleAt(page, at(600, 380));

  // Copy the second rectangle and paste it centred on the pointer.
  await page.keyboard.press('ControlOrMeta+c');
  await page.mouse.move(at(900, 500).x, at(900, 500).y);
  await page.keyboard.press('ControlOrMeta+v');
  await expect(items(page)).toHaveCount(3);
  await expect.poll(() => geometry(page, 2)).toMatchObject({ x: 820, y: 440 });
  await expect(items(page).nth(2)).toHaveText('Rectangle (selected)');

  // Align the tops of all three from the properties panel, then distribute them.
  await page.keyboard.press('Control+a');
  await page.getByRole('complementary', { name: 'Properties' }).getByLabel('Align top').click();
  await expect.poll(() => geometry(page, 1)).toMatchObject({ y: 240 });
  await expect.poll(() => geometry(page, 2)).toMatchObject({ y: 240 });

  // The floating toolbar offers the same actions next to the selection.
  const floating = page.getByRole('toolbar', { name: 'Selection actions' });
  await expect(floating.getByRole('button', { name: 'Group' })).toBeVisible();
  await floating.getByRole('button', { name: 'Group' }).click();
  await expect(items(page).last()).toHaveText('Group (selected)');
  await floating.getByRole('button', { name: 'Ungroup' }).click();
  await page.keyboard.press('Escape');

  // An elbow connector between the first two rectangles.
  await page.keyboard.press('l');
  await drag(page, at(300, 300), at(600, 300));
  await expect(items(page).last()).toHaveText('Connector (selected)');
  await page.getByRole('radio', { name: 'Elbow' }).click();
  await expect(items(page).last()).toHaveAttribute('data-routing', 'orthogonal');
  await saved(page);

  await open(page, url);
  await expect(items(page)).toHaveCount(4);
  await expect(items(page).last()).toHaveAttribute('data-routing', 'orthogonal');

  // Minimap (hidden until opened, then remembered) and snap-to-grid toggles; "?" opens the shortcuts.
  const minimap = page.getByRole('button', { name: 'Minimap' });
  await expect(page.getByTestId('minimap')).toBeHidden();
  await minimap.click();
  await expect(page.getByTestId('minimap')).toBeVisible();
  await open(page, url);
  await expect(page.getByTestId('minimap')).toBeVisible();
  await minimap.click();
  await expect(page.getByTestId('minimap')).toBeHidden();
  const snap = page.getByRole('button', { name: 'Snap to grid' });
  await snap.click();
  await expect(snap).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Shift+?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
});

test('labels connectors and uses notation arrowheads; both persist', async ({ page }) => {
  const { url, at } = await newBoard(page, 'Diagram');
  await rectangleAt(page, at(300, 300));
  await rectangleAt(page, at(700, 300));
  await page.keyboard.press('l');
  await drag(page, at(300, 300), at(700, 300));
  await expect(items(page).last()).toHaveText('Connector (selected)');

  const panel = page.getByRole('complementary', { name: 'Properties' });
  const label = async (name: string, value: string) => {
    await panel.getByLabel(name).fill(value);
    await panel.getByLabel(name).press('Enter');
    await panel.getByLabel(name).blur();
  };
  await label('Middle label', 'places');
  await label('End label', '0..*');
  await panel.getByRole('combobox', { name: 'End' }).selectOption({ label: 'Zero or many' });
  await saved(page);

  await open(page, url);
  await expect(items(page)).toHaveCount(3);
  // Rectangles 220–380 and 620–780: the connector runs from x = 380 to 620 at y = 300.
  await page.mouse.click(at(500, 300).x, at(500, 300).y);
  await expect(items(page).last()).toHaveText('Connector (selected)');
  await expect(panel.getByLabel('Middle label')).toHaveValue('places');
  await expect(panel.getByLabel('End label')).toHaveValue('0..*');
  await expect(panel.getByRole('combobox', { name: 'End' })).toHaveValue('er-zero-or-many');

  // Double click near the start edits the start label in place.
  await page.mouse.dblclick(at(410, 300).x, at(410, 300).y);
  // The inline editor is labelled by aria-label; the panel's input by its <label>.
  const inline = page.locator('input[aria-label="Start label"]');
  await expect(inline).toBeFocused();
  await page.keyboard.type('1');
  await page.keyboard.press('Enter');
  await expect(panel.getByLabel('Start label')).toHaveValue('1');

  // The end label sits beside the line (centred 22 before the end, 12 above it): its box is clickable.
  await page.mouse.dblclick(at(598, 286).x, at(598, 286).y);
  await expect(page.locator('input[aria-label="End label"]')).toBeFocused();
  await page.keyboard.type('1..*');
  await page.keyboard.press('Enter');
  await expect(panel.getByLabel('End label')).toHaveValue('1..*');
  await saved(page);
});

test('flowchart: symbol, next step, reload', async ({ page }) => {
  const { url, at } = await newBoard(page, 'Flowchart');
  const boardId = url.split('/boards/')[1]!;

  await page.getByRole('button', { name: 'Flowchart', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Start / end' }).click();
  // A 160 × 120 symbol centred on the click: 220–380, 240–360.
  await page.mouse.click(at(300, 300).x, at(300, 300).y);
  await expect(items(page)).toHaveText(['Start / end (selected)']);
  await expect(items(page).first()).toHaveAttribute('data-type', 'TERMINATOR');

  // Text is entered like for other shapes: double click opens the editor.
  await page.mouse.dblclick(at(300, 300).x, at(300, 300).y);
  const editor = page.getByLabel('Edit text');
  await expect(editor).toBeFocused();
  await page.keyboard.type('Start');
  await page.keyboard.press('Escape');
  await expect(items(page).first()).toHaveText('Start / end: Start (selected)');

  // The "+" handle sits 26 px outside the middle of the right edge (x = 380, y = 300); it creates the next step.
  await page.mouse.click(at(406, 300).x, at(406, 300).y);
  await expect(editor).toBeFocused();
  await page.keyboard.type('Read input');
  await page.keyboard.press('Escape');
  await expect(items(page)).toHaveCount(3);
  await saved(page);

  await open(page, url);
  await expect(items(page)).toHaveCount(3);
  await expect(items(page).nth(0)).toHaveAttribute('data-type', 'TERMINATOR');
  await expect(items(page).nth(1)).toHaveAttribute('data-type', 'TERMINATOR');
  await expect(items(page).nth(2)).toHaveAttribute('data-type', 'CONNECTOR');
  await expect(items(page).nth(0)).toContainText('Start');
  await expect(items(page).nth(1)).toContainText('Read input');

  // The persisted connector is attached to both symbols.
  const response = await page.request.get(`/api/v1/boards/${boardId}/canvas`);
  expect(response.ok()).toBe(true);
  const { elements } = (await response.json()) as {
    elements: {
      id: string;
      type: string;
      properties: { source?: { elementId: string | null }; target?: { elementId: string | null } };
    }[];
  };
  const symbols = elements.filter((e) => e.type === 'TERMINATOR');
  const connector = elements.find((e) => e.type === 'CONNECTOR')!;
  expect(symbols).toHaveLength(2);
  expect([connector.properties.source?.elementId, connector.properties.target?.elementId]).toEqual(
    symbols.map((s) => s.id),
  );
});

test('entities: column relation survives reload and reorder', async ({ page }) => {
  const { url, at } = await newBoard(page, 'ER');
  const boardId = url.split('/boards/')[1]!;
  const nameEditor = page.getByLabel('Entity name');
  const columnEditor = page.getByLabel('Column name');

  // A click creates an entity (240 wide) and opens its name editor; Enter moves on, and Enter on the last row adds a column.
  await page.getByRole('button', { name: 'Entity', exact: true }).click();
  await page.mouse.click(at(250, 200).x, at(250, 200).y);
  await expect(nameEditor).toBeFocused();
  await page.keyboard.type('users');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Entity', exact: true }).click();
  await page.mouse.click(at(650, 200).x, at(650, 200).y);
  await expect(nameEditor).toBeFocused();
  await page.keyboard.type('orders');
  await page.keyboard.press('Enter');
  await expect(columnEditor).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(columnEditor).toBeFocused();
  await page.keyboard.type('user_id');
  await page.keyboard.press('Escape');
  await expect(items(page)).toHaveCount(2);
  await expect(items(page).nth(0)).toHaveAttribute('data-type', 'ENTITY');
  await expect(items(page).nth(1)).toHaveAttribute('data-type', 'ENTITY');

  // Rows are 28 high below a 30.8 header: the connector runs from orders.user_id (row 2) to users.id (row 1).
  const users = await geometry(page, 0);
  const orders = await geometry(page, 1);
  const from = at(orders.x + 60, orders.y + 30.8 + 28 + 14);
  const to = at(users.x + 60, users.y + 30.8 + 14);
  await page.keyboard.press('l');
  await drag(page, from, to);
  await expect(items(page)).toHaveCount(3);
  await expect(items(page).last()).toHaveAttribute('data-type', 'CONNECTOR');
  await saved(page);

  type Endpoint = { elementId: string | null; columnId?: string | null; y?: number };
  type Api = {
    id: string;
    type: string;
    properties: {
      name?: string;
      source?: Endpoint;
      target?: Endpoint;
      columns?: { id: string; name: string }[];
    };
  };
  const load = async () => {
    const response = await page.request.get(`/api/v1/boards/${boardId}/canvas`);
    expect(response.ok()).toBe(true);
    const { elements } = (await response.json()) as { elements: Api[] };
    const entities = elements.filter((e) => e.type === 'ENTITY');
    const connector = elements.find((e) => e.type === 'CONNECTOR')!;
    const columnOf = (name: string) =>
      entities.flatMap((e) => e.properties.columns ?? []).find((c) => c.name === name)!;
    const entityNamed = (name: string) => entities.find((e) => e.properties.name === name)!;
    return { connector, columnOf, entityNamed };
  };

  await open(page, url);
  await expect(items(page)).toHaveCount(3);
  const before = await load();
  const userId = before.columnOf('user_id').id;
  // Both entities have a column named `id`: take the one of `users`.
  const usersEntity = before.entityNamed('users');
  const ordersEntity = before.entityNamed('orders');
  const usersIdColumn = usersEntity.properties.columns!.find((c) => c.name === 'id')!;
  expect(before.connector.properties.source).toMatchObject({
    elementId: ordersEntity.id,
    columnId: userId,
  });
  expect(before.connector.properties.target).toMatchObject({
    elementId: usersEntity.id,
    columnId: usersIdColumn.id,
  });
  const connectorBefore = await geometry(page, 2);

  // Reordering a column in the panel keeps the relation attached to the same column.
  const header = at(orders.x + 120, orders.y + 15);
  await page.mouse.click(header.x, header.y);
  await page.getByRole('button', { name: 'Move up user_id' }).click();
  await saved(page);
  const after = await load();
  expect(after.entityNamed('orders').properties.columns![0]!.name).toBe('user_id');
  expect(after.connector.properties.source?.columnId).toBe(userId);
  expect(after.connector.properties.target?.columnId).toBe(usersIdColumn.id);
  // Stored end points are not authoritative for attached ends; the rendered box follows the row. user_id was one row
  // (28) below users.id and is now level with it, so the connector collapses from 28 high to a flat line.
  const connectorAfter = await geometry(page, 2);
  expect(connectorBefore.height).toBeCloseTo(28, 0);
  expect(connectorAfter.height).toBeLessThanOrEqual(1);
  expect(connectorAfter.y).toBeCloseTo(connectorBefore.y, 0);

  await open(page, url);
  const reloaded = await load();
  expect(reloaded.connector.properties.source?.columnId).toBe(userId);
});

test('UML class: name, members typed with Enter, panel toggles; survive reload', async ({
  page,
}) => {
  const { url, at } = await newBoard(page, 'UML');
  const boardId = url.split('/boards/')[1]!;

  await page.getByRole('button', { name: 'UML', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Class' }).click();
  await page.mouse.click(at(300, 200).x, at(300, 200).y);
  await expect(page.getByLabel('Class name')).toBeFocused();
  await page.keyboard.type('User');
  await page.keyboard.press('Escape');
  await expect(items(page)).toHaveCount(1);
  await expect(items(page).first()).toHaveAttribute('data-type', 'UML_CLASS');

  // Double click on the empty attributes compartment (just below the 30.8 high name line) adds a member.
  const box = await geometry(page, 0);
  const attributes = at(box.x + 40, box.y + 30.8 + 4);
  await page.mouse.dblclick(attributes.x, attributes.y);
  const memberEditor = page.getByLabel('Class member');
  await expect(memberEditor).toBeFocused();
  await page.keyboard.type('- id: UUID');
  await page.keyboard.press('Enter');
  await page.keyboard.type('- email: String');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(memberEditor).toHaveCount(0);

  // The panel adds a method and marks it static.
  await page.getByRole('button', { name: 'Add method' }).click();
  await page.getByLabel('Text of method 1').fill('+ instance(): User');
  await page.getByLabel('Text of method 1').press('Enter');
  await page.getByLabel('Static + instance(): User').check();
  await page.getByLabel('Stereotype').fill('entity');
  await page.getByLabel('Stereotype').press('Enter');
  await saved(page);

  await open(page, url);
  await expect(items(page)).toHaveCount(1);
  const response = await page.request.get(`/api/v1/boards/${boardId}/canvas`);
  expect(response.ok()).toBe(true);
  const { elements } = (await response.json()) as {
    elements: { type: string; height: number; properties: Record<string, unknown> }[];
  };
  expect(elements[0]).toMatchObject({
    type: 'UML_CLASS',
    properties: {
      name: 'User',
      stereotype: 'entity',
      attributes: [{ text: '- id: UUID' }, { text: '- email: String' }],
      methods: [{ text: '+ instance(): User', static: true }],
    },
  });
  // Height is derived: 16.8 stereotype + 30.8 name + (2 × 22.4 + 8.4) + (22.4 + 8.4).
  expect(elements[0]!.height).toBeCloseTo(16.8 + 30.8 + 53.2 + 30.8, 0);
});

test('UML state diagram: state, initial and final states, a transition; survive reload', async ({
  page,
}) => {
  const { url, at } = await newBoard(page, 'States');
  const boardId = url.split('/boards/')[1]!;
  const place = async (item: string, x: number, y: number) => {
    await page.getByRole('button', { name: 'UML', exact: true }).click();
    await page.getByRole('menuitem', { name: item, exact: true }).click();
    await page.mouse.click(at(x, y).x, at(x, y).y);
  };

  await place('Initial state', 150, 200);
  await place('State', 400, 200);
  await page.keyboard.type('Idle');
  await page.keyboard.press('Escape');
  await place('Final state', 650, 200);
  await expect(items(page)).toHaveCount(3);

  // Transition from the initial state (centre 150, 200) to the state (left edge at 320).
  await page.keyboard.press('Escape');
  await page.keyboard.press('l');
  await drag(page, at(150, 200), at(400, 200));
  await expect(items(page)).toHaveCount(4);
  await saved(page);

  await open(page, url);
  await expect(items(page)).toHaveCount(4);
  const response = await page.request.get(`/api/v1/boards/${boardId}/canvas`);
  const { elements } = (await response.json()) as {
    elements: {
      id: string;
      type: string;
      properties: { text?: string; source?: { elementId: string | null } };
    }[];
  };
  const byType = (type: string) => elements.filter((e) => e.type === type);
  const initial = byType('ELLIPSE')[0]!;
  expect(byType('RECTANGLE')[0]!.properties.text).toBe('Idle');
  expect(byType('FINAL_STATE')).toHaveLength(1);
  expect(byType('CONNECTOR')[0]!.properties.source?.elementId).toBe(initial.id);
});

test('UML sequence diagram: lifelines and a message that follows a moved lifeline; survive reload', async ({
  page,
}) => {
  const { url, at } = await newBoard(page, 'Sequence');
  const boardId = url.split('/boards/')[1]!;
  const place = async (name: string, x: number) => {
    await page.getByRole('button', { name: 'UML', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Lifeline', exact: true }).click();
    await page.mouse.click(at(x, 300).x, at(x, 300).y);
    // A 120 × 360 lifeline centred on the click (top at 120) opens its name editor.
    const input = page.getByLabel('Lifeline name');
    await expect(input).toBeFocused();
    await input.fill(name);
    await input.press('Enter');
  };

  await place('Client', 200);
  await place('Server', 500);
  await expect(items(page)).toHaveCount(2);

  // A message from the client's line at y 250 to the server: horizontal, attached 130 below the lifeline tops.
  await page.keyboard.press('Escape');
  await page.keyboard.press('l');
  await drag(page, at(200, 250), at(500, 320));
  await expect(items(page)).toHaveCount(3);

  // Move the server down by 100 by its head; the message end goes with it.
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');
  await drag(page, at(500, 135), at(500, 235));
  await saved(page);

  await open(page, url);
  await expect(items(page)).toHaveCount(3);
  const response = await page.request.get(`/api/v1/boards/${boardId}/canvas`);
  const { elements } = (await response.json()) as {
    elements: {
      id: string;
      type: string;
      y: number;
      height: number;
      properties: {
        name?: string;
        source?: { elementId: string | null; lifelineY?: number };
        target?: { elementId: string | null; lifelineY?: number };
      };
    }[];
  };
  const lifelines = elements.filter((e) => e.type === 'LIFELINE');
  const server = lifelines.find((e) => e.properties.name === 'Server')!;
  const client = lifelines.find((e) => e.properties.name === 'Client')!;
  expect(client.y).toBeCloseTo(120, 0);
  expect(server.y).toBeCloseTo(220, 0);
  const message = elements.find((e) => e.type === 'CONNECTOR')!;
  expect(message.properties.source).toMatchObject({ elementId: client.id });
  expect(message.properties.target).toMatchObject({ elementId: server.id });
  expect(message.properties.source?.lifelineY).toBeCloseTo(130, 0);
  expect(message.properties.target?.lifelineY).toBeCloseTo(130, 0);
  // The message now runs from y 250 to y 350.
  expect(message.height).toBeCloseTo(100, 0);
});

test('BPMN: pool with lanes, events, a task and a gateway; rename a lane; survive reload', async ({
  page,
}) => {
  const { url, at } = await newBoard(page, 'Process');
  const boardId = url.split('/boards/')[1]!;
  const place = async (item: string, x: number, y: number) => {
    await page.getByRole('button', { name: 'BPMN', exact: true }).click();
    await page.getByRole('menuitem', { name: item, exact: true }).click();
    await page.mouse.click(at(x, y).x, at(x, y).y);
  };

  // An 800 × 400 pool centred on (500, 300): lanes at y 100–300 and 300–500, header band x 100–132.
  await place('Pool', 500, 300);
  await expect(items(page)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await place('Start event', 200, 200);
  await place('Task', 400, 200);
  await page.keyboard.type('Check order');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await place('Exclusive gateway', 600, 200);
  await place('End event', 800, 400);
  await expect(items(page)).toHaveCount(5);

  await page.keyboard.press('Escape');
  await page.keyboard.press('l');
  await drag(page, at(200, 200), at(400, 200));
  await expect(items(page)).toHaveCount(6);

  // Rename the second lane from its header band.
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');
  await page.mouse.dblclick(at(115, 420).x, at(115, 420).y);
  const laneName = page.getByLabel('Lane name');
  await expect(laneName).toBeFocused();
  await laneName.fill('Warehouse');
  await laneName.press('Enter');
  await saved(page);

  await open(page, url);
  await expect(items(page)).toHaveCount(6);
  const response = await page.request.get(`/api/v1/boards/${boardId}/canvas`);
  const { elements } = (await response.json()) as {
    elements: {
      id: string;
      type: string;
      parentId: string | null;
      properties: {
        text?: string;
        lanes?: { name: string }[];
        source?: { elementId: string | null };
        strokeWidth?: number;
      };
    }[];
  };
  const pool = elements.find((e) => e.type === 'FRAME')!;
  expect(pool.properties.lanes?.map((lane) => lane.name)).toEqual(['Lane 1', 'Warehouse']);
  const members = elements.filter((e) => e.parentId === pool.id).map((e) => e.type);
  expect(members.sort()).toEqual([
    'CONNECTOR',
    'ELLIPSE',
    'ELLIPSE',
    'GATEWAY_EXCLUSIVE',
    'RECTANGLE',
  ]);
  const start = elements.find((e) => e.type === 'ELLIPSE' && e.properties.strokeWidth === 2)!;
  expect(elements.find((e) => e.type === 'RECTANGLE')!.properties.text).toBe('Check order');
  expect(elements.find((e) => e.type === 'CONNECTOR')!.properties.source?.elementId).toBe(start.id);
});
