import { type BrowserContext, expect, type Page, test } from '@playwright/test';

const PASSWORD = 'correct horse battery';

/** Navigates and waits until React has hydrated, so form handlers are attached. */
async function open(page: Page, url: string) {
  await page.goto(url);
  await page.locator('html[data-hydrated="true"]').waitFor();
}

function uniqueEmail(): string {
  return `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

async function register(page: Page, email = uniqueEmail(), name = 'E2E User') {
  await open(page, '/register');
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  return email;
}

async function login(page: Page, email: string, password = PASSWORD) {
  await open(page, '/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function cookieNames(context: BrowserContext): Promise<string[]> {
  return (await context.cookies()).map((c) => c.name).sort();
}

test('registers, stays signed in across reloads (SSR) and signs out', async ({ page, context }) => {
  await register(page, uniqueEmail(), 'Ada Lovelace');
  await expect(page.getByRole('heading', { name: 'Welcome, Ada Lovelace' })).toBeVisible();

  const session = (await context.cookies()).find((c) => c.name === 'board_at');
  expect(session?.httpOnly).toBe(true);
  expect(session?.sameSite).toBe('Lax');

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Welcome, Ada Lovelace' })).toBeVisible();
  await page.locator('html[data-hydrated="true"]').waitFor();

  await page.getByRole('banner').getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(await cookieNames(context)).toEqual(['board_csrf']);

  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login\?redirect=%2Fdashboard$/);
});

test('server-renders the redirect for anonymous users', async ({ request }) => {
  const response = await request.get('/dashboard', { maxRedirects: 0 });
  expect([302, 307]).toContain(response.status());
  expect(response.headers().location).toMatch(/\/login\?redirect=/);
});

test('rejects a wrong password and honours the redirect after login', async ({ page, browser }) => {
  const email = await register(page);
  const other = await browser.newPage();

  await login(other, email, 'not the password');
  await expect(other.getByRole('alert')).toHaveText('Invalid email or password.');

  await open(other, '/settings/security');
  await expect(other).toHaveURL(/\/login\?redirect=/);
  await other.getByLabel('Email').fill(email);
  await other.getByLabel('Password').fill(PASSWORD);
  await other.getByRole('button', { name: 'Sign in' }).click();
  await expect(other).toHaveURL(/\/settings\/security$/);
  await other.close();
});

test('shows validation errors before calling the API', async ({ page }) => {
  await open(page, '/register');
  await page.getByLabel('Email').fill('not-an-email');
  await page.getByLabel('Password').fill('short');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByLabel('Password')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByLabel('Email')).toHaveAttribute('aria-invalid', 'true');
  await expect(page).toHaveURL(/\/register$/);
});

test('refreshes an expired access token during SSR', async ({ page, context }) => {
  await register(page, uniqueEmail(), 'Refresh Tester');
  const before = (await context.cookies()).find((c) => c.name === 'board_rt')?.value;

  // Simulate access token expiry: only the refresh token (and CSRF cookie) remain.
  await context.clearCookies({ name: 'board_at' });
  await page.goto('/dashboard');

  await expect(page.getByRole('heading', { name: 'Welcome, Refresh Tester' })).toBeVisible();
  const cookies = await context.cookies();
  expect(cookies.some((c) => c.name === 'board_at')).toBe(true);
  expect(cookies.find((c) => c.name === 'board_rt')?.value).not.toBe(before);
});

test('updates the profile name', async ({ page }) => {
  await register(page, uniqueEmail(), 'Old Name');
  await open(page, '/settings/profile');
  await page.getByLabel('Name').fill('New Name');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByRole('status')).toHaveText('Saved.');
  await expect(page.getByRole('banner')).toContainText('New Name');
  await page.reload();
  await expect(page.getByLabel('Name')).toHaveValue('New Name');
});

test('revokes another session and signs out other devices on password change', async ({
  page,
  browser,
}) => {
  const email = await register(page);
  const laptop = await browser.newContext();
  const laptopPage = await laptop.newPage();
  await login(laptopPage, email);
  await expect(laptopPage).toHaveURL(/\/dashboard$/);

  // Revoke the laptop session from the first device.
  await open(page, '/settings/security');
  const sessions = page.getByRole('list', { name: 'Active sessions' });
  await expect(sessions.getByRole('listitem')).toHaveCount(2);
  await sessions.getByRole('button', { name: 'Revoke' }).click();
  await expect(sessions.getByRole('listitem')).toHaveCount(1);

  await laptopPage.reload();
  await expect(laptopPage).toHaveURL(/\/login/);

  // Sign the laptop in again, then change the password on the first device.
  await login(laptopPage, email);
  await expect(laptopPage).toHaveURL(/\/dashboard$/);
  await page.getByLabel('Current password').fill(PASSWORD);
  await page.getByLabel('New password').fill('a brand new passphrase');
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText('Password changed.')).toBeVisible();

  await laptopPage.reload();
  await expect(laptopPage).toHaveURL(/\/login/);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await laptop.close();
});
