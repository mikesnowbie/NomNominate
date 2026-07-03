import { test, expect } from '@playwright/test';

test('production SPA boots: / redirects to /app and the dashboard shell renders', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push(err.message));

  await page.goto('/');

  // Client router redirects / → /app
  await expect(page).toHaveURL(/\/app$/, { timeout: 15_000 });

  // Signed-out dashboard shell: brand heading + Google sign-in CTA
  await expect(page.getByRole('heading', { name: 'NomNominate' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();

  expect(consoleErrors, `console errors during boot:\n${consoleErrors.join('\n')}`).toHaveLength(0);
});
