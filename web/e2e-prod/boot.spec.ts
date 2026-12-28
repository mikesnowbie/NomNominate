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

test('pages are always revalidated and hashed files are cached for good', async ({ page, request }) => {
  const cacheControl = async (path: string) => (await request.get(path)).headers()['cache-control'];

  await page.goto('/');
  const script = await page.locator('script[src^="/assets/"]').first().getAttribute('src');
  expect(script).toBeTruthy();

  // Retried because a new release can take a moment to reach every edge server.
  await expect(async () => {
    for (const path of ['/', '/index.html', '/app', '/s/any-session/vote']) {
      expect(await cacheControl(path), path).toBe('no-cache');
    }
    expect(await cacheControl(script!)).toContain('max-age=31536000');
    // A missing script must not come back as the HTML page.
    expect((await request.get('/assets/does-not-exist.js')).status()).toBe(404);
  }).toPass({ timeout: 30_000 });
});

test('the old address sends shared links to the new one', async ({ request }) => {
  await expect(async () => {
    for (const path of ['/', '/s/any-session/vote']) {
      const response = await request.get(`https://nomnominate-prod.web.app${path}`, { maxRedirects: 0 });
      expect(response.status(), path).toBe(301);
      expect(response.headers()['location']).toBe(`https://nomnominate.web.app${path}`);
    }
  }).toPass({ timeout: 30_000 });
});
