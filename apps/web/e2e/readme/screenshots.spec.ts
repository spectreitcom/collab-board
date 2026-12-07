import { randomUUID } from 'node:crypto';
import path from 'node:path';

import { type Browser, expect, type Page, test } from '@playwright/test';

import { createBoard, createWorkspace, open, register } from '../stack/helpers';

/*
 * README screenshots (not a test suite): builds example boards through the public operations API and the UI, then
 * captures `docs/images/*.png`. Run with `pnpm --filter @board/web screenshots` against an empty stack.
 */

const IMAGES =
  process.env.SCREENSHOTS_DIR ?? path.resolve(import.meta.dirname, '../../../../docs/images');

type Json = Record<string, unknown>;

async function csrf(page: Page): Promise<string> {
  const cookies = await page.context().cookies();
  const token = cookies.find((c) => c.name === 'board_csrf')?.value;
  if (!token) throw new Error('No CSRF cookie');
  return token;
}

async function post(page: Page, url: string, data: Json): Promise<Json> {
  const response = await page.request.post(url, {
    data,
    headers: { 'X-CSRF-Token': await csrf(page) },
  });
  if (!response.ok()) throw new Error(`${url}: ${response.status()} ${await response.text()}`);
  return (await response.json()) as Json;
}

/** Collects element drafts in z-order and commits them as one canvas batch. */
class Canvas {
  private readonly elements: Json[] = [];

  box(
    type: string,
    x: number,
    y: number,
    width: number,
    height: number,
    properties: Json,
    parentId: string | null = null,
  ): string {
    const id = randomUUID();
    this.elements.push({
      id,
      type,
      x,
      y,
      width,
      height,
      rotation: 0,
      orderKey: `a${String(this.elements.length).padStart(4, '0')}`,
      opacity: 1,
      locked: false,
      visible: true,
      parentId,
      properties,
    });
    return id;
  }

  shape(
    type: string,
    x: number,
    y: number,
    width: number,
    height: number,
    props: Json = {},
    parentId: string | null = null,
  ) {
    return this.box(type, x, y, width, height, { ...SHAPE, ...props }, parentId);
  }

  text(x: number, y: number, width: number, text: string, fontSize = 36, fontWeight = 'bold') {
    return this.box('TEXT', x, y, width, fontSize * 1.4, {
      text,
      color: '#111827',
      fontFamily: 'SANS',
      fontSize,
      textAlign: 'left',
      fontWeight,
      fontStyle: 'normal',
      textStyle: fontSize >= 36 ? 'heading2' : 'body',
    });
  }

  connect(
    from: string | { id: string; column?: string; y?: number; anchor?: string },
    to: string | { id: string; column?: string; y?: number; anchor?: string },
    props: Json = {},
  ) {
    const end = (e: string | { id: string; column?: string; y?: number; anchor?: string }) => {
      const ref = typeof e === 'string' ? { id: e } : e;
      const element = this.elements.find((el) => el.id === ref.id)!;
      return {
        elementId: ref.id,
        ...(ref.column ? { columnId: ref.column } : {}),
        ...(ref.y !== undefined ? { lifelineY: ref.y } : {}),
        anchor: ref.anchor ?? 'auto',
        x: (element.x as number) + (element.width as number) / 2,
        y: (element.y as number) + (ref.y ?? (element.height as number) / 2),
      };
    };
    const source = end(from);
    const target = end(to);
    return this.box(
      'CONNECTOR',
      Math.min(source.x, target.x),
      Math.min(source.y, target.y),
      Math.max(1, Math.abs(target.x - source.x)),
      Math.max(1, Math.abs(target.y - source.y)),
      {
        source,
        target,
        routing: 'orthogonal',
        strokeColor: '#334155',
        strokeWidth: 2,
        strokeStyle: 'solid',
        startArrowhead: 'none',
        endArrowhead: 'arrow',
        points: [],
        ...props,
      },
    );
  }

  async commit(page: Page, boardId: string) {
    for (let i = 0; i < this.elements.length; i += 200) {
      await post(page, `/api/v1/boards/${boardId}/operations`, {
        operationId: randomUUID(),
        boardId,
        clientId: 'readme-screenshots',
        baseRevision: '0',
        operations: this.elements.slice(i, i + 200).map((element) => ({
          type: 'CREATE_ELEMENT',
          elementId: element.id,
          payload: { element },
        })),
      });
    }
  }
}

const SHAPE = {
  fillColor: '#ffffff',
  strokeColor: '#111827',
  strokeWidth: 2,
  borderRadius: 0,
  borderStyle: 'solid',
  text: '',
  textColor: '#111827',
  fontSize: 16,
  textAlign: 'center',
};

const col = (id: string, name: string, type: string, pk = false, fk = false) => ({
  id,
  name,
  type,
  pk,
  fk,
});
const member = (id: string, text: string) => ({ id, text, static: false });

function boardIdFromUrl(page: Page): string {
  return page.url().split('/boards/')[1]!.split(/[/?]/)[0]!;
}

/** Opens a board, fits the content and moves the pointer out of the way. */
async function openFitted(page: Page, boardId: string) {
  await open(page, `/boards/${boardId}`);
  const canvas = page.getByTestId('board-canvas');
  await expect(canvas.locator('canvas').first()).toBeVisible();
  await page.getByRole('button', { name: 'Zoom to fit' }).click();
  await page.mouse.move(1430, 450);
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
  await page.waitForTimeout(800);
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: path.join(IMAGES, `${name}.png`) });
}

/** Short e-mail addresses that stay unique across runs against the same database. */
const RUN = Math.random().toString(36).slice(2, 6);
const email = (name: string) => `${name}.${RUN}@example.com`;

async function newUser(browser: Browser, prefix: string, name: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const address = await register(page, email(prefix), name);
  return { page, email: address };
}

async function giveRole(page: Page, boardId: string, label: string, role: string) {
  await open(page, `/boards/${boardId}/settings`);
  const sharing = page.getByRole('region', { name: 'Sharing' });
  await sharing.getByLabel('Person').selectOption({ label });
  await sharing.getByLabel('Board role').selectOption(role);
  await sharing.getByRole('button', { name: 'Give access' }).click();
  await expect(sharing.getByRole('list', { name: 'People with access' })).toContainText(
    label.split(' (')[0]!,
  );
}

test('README screenshots', async ({ page, browser }) => {
  await register(page, email('alice'), 'Alice Johnson');
  const workspaceId = await createWorkspace(page, 'Product team');

  // --- Flowchart ----------------------------------------------------------------------------------------------
  await createBoard(page, 'Checkout flow');
  const flowId = boardIdFromUrl(page);
  const flow = new Canvas();
  flow.text(0, -120, 600, 'Checkout flow');
  const start = flow.shape('TERMINATOR', 0, 0, 180, 64, {
    text: 'Cart',
    fillColor: '#bbf7d0',
    strokeColor: '#166534',
  });
  const input = flow.shape('PARALLELOGRAM', 0, 130, 180, 72, {
    text: 'Enter address',
    fillColor: '#e0f2fe',
    strokeColor: '#0369a1',
  });
  const signed = flow.shape('DIAMOND', 0, 270, 180, 120, {
    text: 'Signed in?',
    fillColor: '#fef9c3',
    strokeColor: '#a16207',
  });
  const login = flow.shape('SUBPROCESS', 340, 294, 200, 72, {
    text: 'Sign in',
    fillColor: '#ede9fe',
    strokeColor: '#6d28d9',
  });
  const loop = flow.shape('PREPARATION', 0, 460, 180, 72, {
    text: 'For each item',
    fillColor: '#ffedd5',
    strokeColor: '#c2410c',
  });
  const pay = flow.shape('RECTANGLE', 0, 600, 180, 72, {
    text: 'Charge card',
    borderRadius: 8,
    fillColor: '#dbeafe',
    strokeColor: '#1d4ed8',
  });
  const ok = flow.shape('DIAMOND', 0, 740, 180, 120, {
    text: 'Paid?',
    fillColor: '#fef9c3',
    strokeColor: '#a16207',
  });
  const retry = flow.shape('RECTANGLE', 340, 764, 200, 72, {
    text: 'Show error',
    borderRadius: 8,
    fillColor: '#fee2e2',
    strokeColor: '#b91c1c',
  });
  const done = flow.shape('TERMINATOR', 0, 930, 180, 64, {
    text: 'Order placed',
    fillColor: '#bbf7d0',
    strokeColor: '#166534',
  });
  flow.connect(start, input);
  flow.connect(input, signed);
  flow.connect(signed, login, { startLabel: 'no' });
  flow.connect(signed, loop, { startLabel: 'yes' });
  flow.connect({ id: login, anchor: 'bottom' }, { id: loop, anchor: 'right' });
  flow.connect(loop, pay);
  flow.connect(pay, ok);
  flow.connect(ok, retry, { startLabel: 'no' });
  flow.connect(
    { id: retry, anchor: 'top' },
    { id: pay, anchor: 'right' },
    { strokeStyle: 'dashed', middleLabel: 'retry' },
  );
  flow.connect(ok, done, { startLabel: 'yes' });
  flow.box('STICKY_NOTE', 660, 120, 240, 200, {
    text: 'Guest checkout?\nDecide before beta',
    backgroundColor: '#fde68a',
    textColor: '#1f2937',
    fontFamily: 'SANS',
    fontSize: 20,
    textAlign: 'center',
    verticalAlign: 'middle',
  });
  await flow.commit(page, flowId);

  // --- ER diagram ---------------------------------------------------------------------------------------------
  await open(page, `/workspaces/${workspaceId}`);
  await createBoard(page, 'Orders database');
  const erId = boardIdFromUrl(page);
  const er = new Canvas();
  er.text(0, -110, 600, 'Orders database');
  const entity = (
    x: number,
    y: number,
    name: string,
    columns: ReturnType<typeof col>[],
    headerColor: string,
  ) =>
    er.box('ENTITY', x, y, 240, 36 + columns.length * 28, {
      name,
      columns,
      headerColor,
      fillColor: '#ffffff',
      strokeColor: '#1e293b',
      textColor: '#111827',
      fontSize: 14,
    });
  const customers = entity(
    0,
    0,
    'customers',
    [
      col('id', 'id', 'uuid', true),
      col('email', 'email', 'text'),
      col('name', 'name', 'text'),
      col('created', 'created_at', 'timestamptz'),
    ],
    '#bfdbfe',
  );
  const orders = entity(
    380,
    0,
    'orders',
    [
      col('id', 'id', 'uuid', true),
      col('customer', 'customer_id', 'uuid', false, true),
      col('status', 'status', 'order_status'),
      col('total', 'total', 'numeric(10,2)'),
      col('placed', 'placed_at', 'timestamptz'),
    ],
    '#bbf7d0',
  );
  const items = entity(
    760,
    0,
    'order_items',
    [
      col('order', 'order_id', 'uuid', true, true),
      col('product', 'product_id', 'uuid', true, true),
      col('qty', 'quantity', 'int'),
      col('price', 'unit_price', 'numeric(10,2)'),
    ],
    '#fde68a',
  );
  const products = entity(
    760,
    260,
    'products',
    [
      col('id', 'id', 'uuid', true),
      col('sku', 'sku', 'text'),
      col('name', 'name', 'text'),
      col('price', 'price', 'numeric(10,2)'),
    ],
    '#fbcfe8',
  );
  const ER = {
    routing: 'orthogonal',
    endArrowhead: 'er-zero-or-many',
    startArrowhead: 'er-only-one',
  };
  er.connect({ id: customers, column: 'id' }, { id: orders, column: 'customer' }, ER);
  er.connect(
    { id: orders, column: 'id' },
    { id: items, column: 'order' },
    { ...ER, endArrowhead: 'er-one-or-many' },
  );
  er.connect({ id: products, column: 'id' }, { id: items, column: 'product' }, ER);
  await er.commit(page, erId);

  // --- UML: class + sequence diagram --------------------------------------------------------------------------
  await open(page, `/workspaces/${workspaceId}`);
  await createBoard(page, 'Billing domain');
  const umlId = boardIdFromUrl(page);
  const uml = new Canvas();
  uml.text(0, -110, 600, 'Billing domain');
  const umlClass = (
    x: number,
    y: number,
    name: string,
    attributes: Json[],
    methods: Json[],
    extra: Json = {},
  ) =>
    uml.box('UML_CLASS', x, y, 260, 60 + (attributes.length + methods.length) * 24, {
      name,
      stereotype: '',
      abstract: false,
      attributes,
      methods,
      headerColor: '#fef3c7',
      fillColor: '#ffffff',
      strokeColor: '#1e293b',
      textColor: '#111827',
      fontSize: 14,
      ...extra,
    });
  const payment = umlClass(
    180,
    0,
    'PaymentMethod',
    [member('a1', '# id: UUID')],
    [member('m1', '+ charge(amount: Money): Receipt')],
    {
      abstract: true,
    },
  );
  const card = umlClass(
    0,
    220,
    'Card',
    [member('a2', '- last4: String'), member('a3', '- expiresAt: Date')],
    [member('m2', '+ charge(amount: Money): Receipt')],
  );
  const wallet = umlClass(
    320,
    220,
    'Wallet',
    [member('a4', '- provider: String')],
    [member('m3', '+ charge(amount: Money): Receipt')],
  );
  const invoice = umlClass(
    -360,
    0,
    'Invoice',
    [member('a5', '- number: String'), member('a6', '- total: Money')],
    [member('m4', '+ pay(method: PaymentMethod)'), member('m5', '+ refund(): void')],
    {
      stereotype: 'entity',
    },
  );
  uml.connect(
    { id: card, anchor: 'top' },
    { id: payment, anchor: 'bottom' },
    { endArrowhead: 'triangle' },
  );
  uml.connect(
    { id: wallet, anchor: 'top' },
    { id: payment, anchor: 'bottom' },
    { endArrowhead: 'triangle' },
  );
  uml.connect(
    { id: invoice, anchor: 'right' },
    { id: payment, anchor: 'left' },
    {
      routing: 'straight',
      endArrowhead: 'open-arrow',
      strokeStyle: 'dashed',
      middleLabel: 'pays with',
    },
  );

  const lifeline = (x: number, name: string, kind: string, activations: Json[]) =>
    uml.box('LIFELINE', x, 0, 140, 520, {
      name,
      kind,
      activations,
      headerColor: '#e0e7ff',
      strokeColor: '#1e293b',
      textColor: '#111827',
      fontSize: 14,
    });
  const customer = lifeline(760, 'Customer', 'actor', []);
  const app = lifeline(960, 'Checkout', 'object', [{ id: 'b1', top: 110, height: 330 }]);
  const gateway = lifeline(1160, 'Payment gateway', 'object', [
    { id: 'b2', top: 180, height: 140 },
  ]);
  const MSG = { routing: 'straight', endArrowhead: 'arrow' };
  uml.connect(
    { id: customer, y: 120 },
    { id: app, y: 120 },
    { ...MSG, middleLabel: 'placeOrder()' },
  );
  uml.connect(
    { id: app, y: 190 },
    { id: gateway, y: 190 },
    { ...MSG, middleLabel: 'authorize(total)' },
  );
  uml.connect(
    { id: gateway, y: 300 },
    { id: app, y: 300 },
    { ...MSG, endArrowhead: 'open-arrow', strokeStyle: 'dashed', middleLabel: 'approved' },
  );
  uml.connect(
    { id: app, y: 420 },
    { id: customer, y: 420 },
    { ...MSG, endArrowhead: 'open-arrow', strokeStyle: 'dashed', middleLabel: 'receipt' },
  );
  await uml.commit(page, umlId);

  // --- BPMN process -------------------------------------------------------------------------------------------
  await open(page, `/workspaces/${workspaceId}`);
  await createBoard(page, 'Order fulfilment');
  const bpmnId = boardIdFromUrl(page);
  const bpmn = new Canvas();
  bpmn.text(0, -110, 600, 'Order fulfilment');
  const pool = bpmn.box('FRAME', 0, 0, 1180, 660, {
    title: 'Online shop',
    backgroundColor: '#ffffff',
    lanes: [
      { id: 'sales', name: 'Sales', size: 1 },
      { id: 'warehouse', name: 'Warehouse', size: 1 },
      { id: 'shipping', name: 'Shipping', size: 1 },
    ],
  });
  const B = { fillColor: '#ffffff', strokeColor: '#111827' };
  const task = (x: number, y: number, text: string) =>
    bpmn.shape('RECTANGLE', x, y, 140, 80, { ...B, text, borderRadius: 10, fontSize: 15 }, pool);
  const s = bpmn.shape('ELLIPSE', 100, 92, 36, 36, B, pool);
  const t1 = task(190, 70, 'Receive order');
  const g1 = bpmn.shape('GATEWAY_EXCLUSIVE', 390, 85, 50, 50, B, pool);
  const t2 = task(600, 70, 'Notify customer');
  const e1 = bpmn.shape('ELLIPSE', 820, 92, 36, 36, { ...B, strokeWidth: 5 }, pool);
  const g2 = bpmn.shape('GATEWAY_PARALLEL', 390, 305, 50, 50, B, pool);
  const t3 = task(520, 245, 'Pick items');
  const t4 = task(520, 335, 'Print invoice');
  const g3 = bpmn.shape('GATEWAY_PARALLEL', 740, 305, 50, 50, B, pool);
  const i1 = bpmn.shape('INTERMEDIATE_EVENT', 747, 532, 36, 36, B, pool);
  const t5 = task(860, 510, 'Ship parcel');
  const e2 = bpmn.shape('ELLIPSE', 1070, 532, 36, 36, { ...B, strokeWidth: 5 }, pool);
  const P = { routing: 'orthogonal', strokeColor: '#111827' };
  bpmn.connect(s, t1, P);
  bpmn.connect(t1, g1, P);
  bpmn.connect(g1, t2, { ...P, middleLabel: 'out of stock' });
  bpmn.connect(t2, e1, P);
  bpmn.connect(g1, g2, { ...P, startLabel: 'in stock' });
  bpmn.connect(g2, t3, P);
  bpmn.connect(g2, t4, P);
  bpmn.connect(t3, g3, P);
  bpmn.connect(t4, g3, P);
  bpmn.connect(g3, i1, P);
  bpmn.connect(i1, t5, P);
  bpmn.connect(t5, e2, P);
  await bpmn.commit(page, bpmnId);

  // --- Mind map -----------------------------------------------------------------------------------------------
  await open(page, `/workspaces/${workspaceId}`);
  await page.getByRole('button', { name: 'New board' }).click();
  const dialog = page.getByRole('dialog', { name: 'New board' });
  await dialog.getByLabel('Name').fill('Roadmap 2027');
  await dialog.getByLabel('Type').selectOption({ label: 'Mind map' });
  await dialog.getByRole('button', { name: 'Create board' }).click();
  await expect(page.getByTestId('mindmap-canvas').locator('canvas').first()).toBeVisible();
  const mapId = boardIdFromUrl(page);
  await page.keyboard.type('Roadmap 2027');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
  const snapshot = (await (await page.request.get(`/api/v1/boards/${mapId}/mindmap`)).json()) as {
    revision: string;
    topics: { id: string; parentId: string | null }[];
    settings: { version: number };
  };
  const root = snapshot.topics.find((t) => t.parentId === null)!.id;
  const tree: [string, string[]][] = [
    ['Discovery', ['Customer interviews', 'Pricing research', 'Competitor teardown']],
    ['Build', ['Mobile app', 'Public API', 'Offline mode']],
    ['Launch', ['Beta program', 'Marketing site']],
    ['Growth', ['Referral program', 'Templates gallery']],
    ['Metrics', ['Activation', 'Retention', 'NPS']],
  ];
  const ops: Json[] = [];
  tree.forEach(([branch, leaves], i) => {
    const branchId = randomUUID();
    ops.push({
      type: 'ADD_TOPIC',
      topicId: branchId,
      payload: { parentId: root, orderKey: `b${i}`, side: i < 3 ? 'RIGHT' : 'LEFT', title: branch },
    });
    leaves.forEach((leaf, j) =>
      ops.push({
        type: 'ADD_TOPIC',
        topicId: randomUUID(),
        payload: { parentId: branchId, orderKey: `c${j}`, side: null, title: leaf },
      }),
    );
  });
  ops.push({
    type: 'UPDATE_MAP',
    expectedVersion: snapshot.settings.version,
    payload: {
      changes: {
        theme: 'ocean',
        branchColoring: 'RAINBOW',
        taperedBranches: true,
        spacing: 'SPACIOUS',
      },
    },
  });
  await post(page, `/api/v1/boards/${mapId}/mindmap/operations`, {
    operationId: randomUUID(),
    boardId: mapId,
    clientId: 'readme-screenshots',
    baseRevision: snapshot.revision,
    operations: ops,
  });

  // --- People: Bob joins the workspace, Carol is invited to one board -------------------------------------------
  const bob = await newUser(browser, 'bob', 'Bob Nowak');
  await open(page, `/workspaces/${workspaceId}/members`);
  await page.getByLabel('Email').fill(bob.email);
  await page.getByRole('button', { name: 'Create invite link' }).click();
  const link = await page.getByRole('textbox', { name: 'Invitation link' }).inputValue();
  await open(bob.page, new URL(link).pathname);
  await bob.page.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(bob.page.getByRole('heading', { level: 1, name: 'Product team' })).toBeVisible();
  await open(bob.page, '/dashboard');
  // Bob reads the earlier notifications so the bell shows only the ones staged below.
  await bob.page.getByRole('button', { name: /^Notifications/ }).click();
  const markAll = bob.page.getByRole('button', { name: 'Mark all as read' });
  if (await markAll.isEnabled()) await markAll.click();
  await bob.page.keyboard.press('Escape');

  const carol = await newUser(browser, 'carol', 'Carol Diaz');

  // Board settings: Bob gets the Editor role, Carol a pending invitation, plus a share link.
  await giveRole(page, flowId, `Bob Nowak (${bob.email})`, 'EDITOR');
  await giveRole(page, bpmnId, `Bob Nowak (${bob.email})`, 'EDITOR');
  const invite = page.getByRole('region', { name: 'Invite by email' });
  await invite.getByLabel('Email').fill(carol.email);
  await invite.getByLabel('Invitation role').selectOption('COMMENTER');
  await invite.getByRole('button', { name: 'Invite' }).click();
  await expect(invite.getByRole('list', { name: 'Pending board invitations' })).toContainText(
    carol.email,
  );
  const links = page.getByRole('region', { name: 'Share links' });
  await links.getByRole('button', { name: 'Turn on link sharing' }).click();
  await links.getByLabel('Link role').selectOption('VIEWER');
  await links.getByLabel('Expires').selectOption('7');
  await links.getByRole('button', { name: 'Create link' }).click();
  await expect(links.getByRole('list', { name: 'Active share links' })).toContainText(
    'Viewer link',
  );
  await page.mouse.move(0, 0);
  await page.screenshot({ path: path.join(IMAGES, 'sharing.png'), fullPage: true });

  // --- Comments: Alice mentions Bob on the flowchart, Bob replies ------------------------------------------------
  await openFitted(page, flowId);
  const canvasBox = (await page.getByTestId('board-canvas').boundingBox())!;
  await page.keyboard.press('c');
  // The sticky note sits at the top right of the fitted flowchart.
  await page.mouse.click(
    canvasBox.x + canvasBox.width * 0.66,
    canvasBox.y + canvasBox.height * 0.25,
  );
  const composer = page.getByRole('dialog', { name: 'New comment' });
  const comment = composer.getByRole('combobox', { name: 'Comment' });
  await comment.pressSequentially('Can we support guest checkout here? @Bob');
  await composer.getByRole('option', { name: /Bob/ }).click();
  await comment.press('Enter');
  await expect(composer).toHaveCount(0);

  await open(bob.page, `/boards/${flowId}`);
  await bob.page.locator('[data-testid^="comment-pin-"]').click();
  const bobPopover = bob.page.getByTestId('thread-popover');
  const reply = bobPopover.getByRole('combobox', { name: 'Reply' });
  await reply.fill('Yes, behind a feature flag. I will add a branch after "Signed in?".');
  await reply.press('Enter');
  await expect(bobPopover).toContainText('feature flag');

  await openFitted(page, flowId);
  await page.locator('[data-testid^="comment-pin-"]').click();
  await expect(page.getByTestId('thread-popover')).toContainText('feature flag');
  await page.mouse.move(canvasBox.x + 10, canvasBox.y + canvasBox.height - 10);
  await shot(page, 'comments');

  // --- Notifications: Carol's bell (board invitation) and Bob's (role + mention were read by opening) ----------
  await open(carol.page, '/dashboard');
  await expect(carol.page.getByTestId('notification-badge')).toHaveText('1');
  // Alice also invites Carol to the workspace, so the list shows two kinds of notifications.
  await open(page, `/workspaces/${workspaceId}/members`);
  await page.getByLabel('Email').fill(carol.email);
  await page.getByRole('button', { name: 'Create invite link' }).click();
  await expect(carol.page.getByTestId('notification-badge')).toHaveText('2');
  await carol.page.getByRole('button', { name: /^Notifications/ }).click();
  await expect(carol.page.getByTestId('notification-item')).toHaveCount(2);
  await carol.page.waitForTimeout(500);
  await carol.page.screenshot({
    path: path.join(IMAGES, 'notifications.png'),
    clip: { x: 566, y: 0, width: 714, height: 350 },
  });

  // --- Diagram boards -----------------------------------------------------------------------------------------
  for (const [id, name] of [
    [flowId, 'flowchart'],
    [erId, 'er-diagram'],
    [umlId, 'uml'],
    [bpmnId, 'bpmn'],
  ] as const) {
    await openFitted(page, id);
    await shot(page, name);
  }

  // --- Mind map: map and outline ------------------------------------------------------------------------------
  await open(page, `/boards/${mapId}`);
  await expect(page.getByTestId('mindmap-canvas').locator('canvas').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await page.mouse.move(1430, 880);
  await page.waitForTimeout(800);
  await shot(page, 'mindmap');
});
