import { expect, test } from '@playwright/test';

test('home page is server-rendered', async ({ request }) => {
  const response = await request.get('/');
  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(html).toContain('Think together on an infinite canvas.');
  expect(html).toContain('<html lang="en"');
});

test('home page hydrates and reports API status', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Think together on an infinite canvas.' }),
  ).toBeVisible();
  // No API runs in this smoke test, so the client-side check must settle on "unavailable".
  await expect(page.getByRole('status')).toHaveAttribute('data-status', 'unavailable');
});

test('navigates from the header to the sign-in page', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('banner').getByRole('link', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page).toHaveTitle('Sign in · Board');
});

test('protected pages redirect anonymous users to sign in', async ({ page }) => {
  await page.goto('/settings/security');
  await expect(page).toHaveURL(/\/login\?redirect=%2Fsettings%2Fsecurity$/);
});

test('unknown routes render the not-found page', async ({ page }) => {
  await page.goto('/does-not-exist');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});
