import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';

export { expect };

export const T = { timeout: 15_000 };

export const test = base.extend<{ newPerson: () => Promise<Page> }>({
  /** Opens a page with its own storage, so each one is a separate person. */
  newPerson: async ({ browser }, use) => {
    const contexts: BrowserContext[] = [];
    await use(async () => {
      const context = await browser.newContext();
      contexts.push(context);
      return context.newPage();
    });
    await Promise.all(contexts.map((context) => context.close()));
  },
});

/** Signs in through the Auth emulator's stand-in for the Google popup. */
export async function signInAsHost(page: Page) {
  await page.goto('/app');
  const popupPromise = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Sign in with Google' }).click();
  const popup = await popupPromise;
  // Its buttons do nothing until its last script has run.
  await popup.waitForLoadState('load');
  await popup.getByRole('button', { name: 'Add new account' }).click();
  await popup.getByRole('button', { name: 'Auto-generate user information' }).click();
  await popup.getByRole('button', { name: /Sign in with Google/ }).click();
  await expect(page.getByRole('heading', { name: /^Welcome, / })).toBeVisible(T);
}

/** Creates a session as a new host and returns the path guests open. */
export async function createSession(host: Page): Promise<string> {
  await signInAsHost(host);
  await host.goto('/app/session/new');
  await host.getByRole('button', { name: 'Create NomNomination' }).click();
  await expect(host.getByRole('heading', { name: 'Your NomNomination is live!' })).toBeVisible(T);
  const shareUrl = (await host.locator('code').textContent())?.trim() ?? '';
  expect(shareUrl).toMatch(/\/s\/[a-z0-9]{12}$/i);
  return new URL(shareUrl).pathname;
}

export async function join(page: Page, sessionPath: string, nickname: string) {
  await page.goto(sessionPath);
  await expect(page.getByRole('heading', { name: 'Join the group' })).toBeVisible(T);
  await page.locator('#nickname').fill(nickname);
  await page.getByRole('button', { name: 'Join' }).click();
}

export async function submitNomination(page: Page, text: string) {
  await expect(page.getByRole('heading', { name: 'Nominate' })).toBeVisible(T);
  await page.locator('#free-text-0').fill(text);
  await page.getByRole('button', { name: 'Submit nominations' }).click();
  await expectNominated(page);
}

export async function expectNominated(page: Page) {
  await expect(page.getByRole('heading', { name: /You(’|')re in!/ })).toBeVisible(T);
}

export async function submitVote(page: Page) {
  await expect(page.getByRole('heading', { name: 'Cast your vote' })).toBeVisible(T);
  // Center slider = equal preference = valid AHP judgment; submit as-is.
  await page.getByRole('button', { name: 'Submit my vote' }).click();
  await expectVoted(page);
}

export async function expectVoted(page: Page) {
  await expect(page.getByRole('heading', { name: 'Your vote is in! 🗳️' })).toBeVisible(T);
}

/** Merges fields into a document in the Firestore emulator, skipping the security rules. */
export async function seedDocument(path: string, fields: Record<string, unknown>) {
  const mask = Object.keys(fields).map((field) => `updateMask.fieldPaths=${field}`).join('&');
  const response = await fetch(
    `http://127.0.0.1:8080/v1/projects/demo-nomnominate/databases/(default)/documents/${path}?${mask}`,
    { method: 'PATCH', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify({ fields }) }
  );
  expect(response.ok).toBe(true);
}

/** Holds a page's Firestore writes back until the returned function is called. */
export async function holdWrites(page: Page) {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/Firestore\/Write\/channel/, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

/** Deletes a document in the Firestore emulator, skipping the security rules. */
export async function deleteDocument(path: string) {
  const response = await fetch(
    `http://127.0.0.1:8080/v1/projects/demo-nomnominate/databases/(default)/documents/${path}`,
    { method: 'DELETE', headers: { Authorization: 'Bearer owner' } }
  );
  expect(response.ok).toBe(true);
}
