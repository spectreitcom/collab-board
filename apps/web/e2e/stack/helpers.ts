import { type BrowserContext, expect, type Page, type WebSocketRoute } from '@playwright/test';

export const PASSWORD = 'correct horse battery';

/** Navigates and waits until React has hydrated, so form handlers are attached. */
export async function open(page: Page, url: string) {
  await page.goto(url);
  await page.locator('html[data-hydrated="true"]').waitFor();
}

export function uniqueEmail(prefix = 'e2e'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

export async function register(page: Page, email = uniqueEmail(), name = 'E2E User') {
  await open(page, '/register');
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.locator('html[data-hydrated="true"]').waitFor();
  return email;
}

export async function login(page: Page, email: string, password = PASSWORD) {
  await open(page, '/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

export async function createWorkspace(page: Page, name: string) {
  await page.getByRole('button', { name: 'Create workspace' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New workspace' });
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  return page.url().split('/workspaces/')[1]!;
}

export async function createBoard(
  page: Page,
  name: string,
  visibility: 'Everyone in the workspace' | 'Only people with access' = 'Everyone in the workspace',
) {
  await page.getByRole('button', { name: 'New board' }).click();
  const dialog = page.getByRole('dialog', { name: 'New board' });
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByLabel('Who can see it').selectOption({ label: visibility });
  await dialog.getByRole('button', { name: 'Create board' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  return page.url().split('/boards/')[1]!;
}

/**
 * Lets a test cut and restore a browser context's network: HTTP requests fail (offline) and WebSocket connections are
 * closed; reconnection attempts made while offline hang (like on a dead network) until the network is back.
 * Install before the page opens the connection.
 */
export async function controllableNetwork(context: BrowserContext) {
  let online = true;
  const sockets: WebSocketRoute[] = [];
  const held: WebSocketRoute[] = [];
  await context.routeWebSocket(/\/socket\.io\//, (ws) => {
    if (!online) {
      held.push(ws);
      return;
    }
    ws.connectToServer();
    sockets.push(ws);
  });
  return {
    async disconnect() {
      online = false;
      await context.setOffline(true);
      await Promise.all(sockets.splice(0).map((ws) => ws.close()));
    },
    async reconnect() {
      online = true;
      await context.setOffline(false);
      for (const ws of held.splice(0)) {
        ws.connectToServer();
        sockets.push(ws);
      }
    },
  };
}
