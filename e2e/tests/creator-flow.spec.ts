import { test, expect, type Page } from '@playwright/test';

// ---------------------------------------------------------------------------
// Auth helper — signs in anonymously via the dedicated e2e-signin page.
// Requires Anonymous auth enabled in Firebase project.
// ---------------------------------------------------------------------------
async function signInAnonymously(page: Page) {
  await page.goto('/e2e-signin');
  await expect(page.locator('[data-testid="auth-status"]')).toHaveText('done', {
    timeout: 15_000,
  });
}

// ---------------------------------------------------------------------------
// Smoke: home redirects to /app
// ---------------------------------------------------------------------------
test('root redirects to /app', async ({ page }) => {
  await page.goto('/');
  await page.waitForURL('**/app**');
  await expect(page).toHaveURL(/\/app/);
});

// ---------------------------------------------------------------------------
// Full creator flow
// ---------------------------------------------------------------------------
test.describe('creator flow', () => {
  let sessionId: string;

  test('sign in and reach dashboard', async ({ page }) => {
    await signInAnonymously(page);
    await page.goto('/app');
    await expect(page.locator('h1')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('text=Start a NomNomination')).toBeVisible();
  });

  test('create session and reach lobby', async ({ page }) => {
    await signInAnonymously(page);
    await page.goto('/app/session/new');
    await page.locator('button:has-text("Create NomNomination")').click();

    // Should land on /app/session/<id>
    await page.waitForURL(/\/app\/session\/[a-z0-9]+/, { timeout: 20_000 });
    const url = page.url();
    sessionId = url.split('/app/session/')[1].replace(/\/$/, '');

    await expect(page.locator('h1')).toContainText('NomNomination', { timeout: 10_000 });
    await expect(page.locator('text=Share this link')).toBeVisible();

    // Store for subsequent tests
    process.env._E2E_SESSION_ID = sessionId;
  });

  test('navigate to nominate page', async ({ page }) => {
    const sid = process.env._E2E_SESSION_ID;
    if (!sid) test.skip();
    await signInAnonymously(page);

    await page.goto(`/s/${sid}/nominate`);
    await expect(page.locator('h1:has-text("Nominate")')).toBeVisible({ timeout: 15_000 });
  });

  test('submit nominations', async ({ page }) => {
    const sid = process.env._E2E_SESSION_ID;
    if (!sid) test.skip();
    await signInAnonymously(page);

    await page.goto(`/s/${sid}/nominate`);
    await expect(page.locator('h1:has-text("Nominate")')).toBeVisible({ timeout: 15_000 });

    // Type a free-text nomination
    const firstInput = page.locator('input[placeholder="e.g. Tony\'s Pizza"]').first();
    await firstInput.fill('Test Restaurant');

    await page.locator('button:has-text("Submit nominations")').click();

    // Should reach waiting screen
    await expect(page.locator('text=You\'re in!')).toBeVisible({ timeout: 15_000 });
  });

  test('HostBar is visible to creator on nominate page', async ({ page }) => {
    const sid = process.env._E2E_SESSION_ID;
    if (!sid) test.skip();
    await signInAnonymously(page);

    await page.goto(`/s/${sid}/nominate`);
    // HostBar shows for the creator (same anonymous user who created the session)
    await expect(page.locator('text=Start voting')).toBeVisible({ timeout: 15_000 });
  });
});

// ---------------------------------------------------------------------------
// Participant join flow
// ---------------------------------------------------------------------------
test.describe('participant join flow', () => {
  test('join page renders and accepts a nickname', async ({ page }) => {
    // Use an existing session from env or create a throwaway one
    const sid = process.env._E2E_SESSION_ID;
    if (!sid) test.skip();

    // Open in a fresh context simulating a different participant
    await page.goto(`/s/${sid}`);
    await expect(page.locator('h1:has-text("Join")')).toBeVisible({ timeout: 15_000 });

    await page.locator('input#nickname').fill('Playwright');
    await page.locator('button:has-text("Join")').click();

    // Should navigate to nominate page after joining
    await page.waitForURL(`**/s/${sid}/nominate`, { timeout: 20_000 });
    await expect(page.locator('h1:has-text("Nominate")')).toBeVisible();
  });
});
