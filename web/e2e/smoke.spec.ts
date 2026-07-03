import { test, expect, type Page } from '@playwright/test';

/**
 * Full decision loop against the local Auth + Firestore emulators:
 * create → join → nominate → narrow (auto) → vote → tabulate → result.
 *
 * Context A is the creator. It signs in anonymously by visiting a join URL
 * (the join page signs in automatically) — the security rules only require
 * an authenticated uid whose creatorUid matches, so this exercises the full
 * creator write path without automating Google's sign-in popup. The Google
 * sign-in UI itself is verified manually in production (plan U9).
 */

async function submitNomination(page: Page, text: string) {
  await expect(page.getByRole('heading', { name: 'Nominate' })).toBeVisible({ timeout: 15_000 });
  await page.locator('#free-text-0').fill(text);
  await page.getByRole('button', { name: 'Submit nominations' }).click();
  await expect(page.getByRole('heading', { name: /You(’|')re in!/ })).toBeVisible({ timeout: 15_000 });
}

async function submitVote(page: Page) {
  await expect(page.getByRole('heading', { name: 'Cast your vote' })).toBeVisible({ timeout: 15_000 });
  // Center slider = equal preference = valid AHP judgment; submit as-is.
  await page.getByRole('button', { name: 'Submit my vote' }).click();
  await expect(page.getByRole('heading', { name: 'Your vote is in! 🗳️' })).toBeVisible({ timeout: 15_000 });
}

test('full decision loop: create → join → nominate → vote → result', async ({ browser }) => {
  const contextA = await browser.newContext();
  const contextB = await browser.newContext();
  const creator = await contextA.newPage();
  const voter = await contextB.newPage();

  // --- Creator: anonymous sign-in via a join URL, then create the session ---
  await creator.goto('/s/bootstrap-auth');
  await expect(creator.getByRole('heading', { name: 'Join the group' })).toBeVisible({ timeout: 15_000 });

  await creator.goto('/app/session/new');
  await creator.getByRole('button', { name: 'Create NomNomination' }).click();
  await expect(creator.getByRole('heading', { name: 'Your NomNomination is live!' })).toBeVisible({
    timeout: 15_000,
  });

  const shareUrl = (await creator.locator('code').textContent())?.trim() ?? '';
  expect(shareUrl).toMatch(/\/s\/[a-z0-9]{12}$/i);
  const sessionPath = new URL(shareUrl).pathname;

  // --- Voter: deep-link join (fresh context; proves the SPA rewrite path) ---
  await voter.goto(sessionPath);
  await expect(voter.getByRole('heading', { name: 'Join the group' })).toBeVisible({ timeout: 15_000 });
  await voter.locator('#nickname').fill('TacoLover');
  await voter.getByRole('button', { name: 'Join' }).click();

  // --- Both nominate ---
  await submitNomination(voter, 'Pizza');
  await creator.goto(`${sessionPath}/nominate`);
  await submitNomination(creator, 'Tacos');

  // --- Creator advances to voting (2 unique options ≤ cap → auto-open) ---
  await creator.getByRole('button', { name: 'Start voting →' }).click();

  // --- Both vote ---
  await submitVote(creator);
  await submitVote(voter);

  // --- Creator tabulates (client-side orchestration) ---
  await creator.getByRole('button', { name: 'Tabulate results →' }).click();

  // --- Both see the result ---
  for (const page of [creator, voter]) {
    await expect(page.getByText('🏆 Winner!')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('2 voters participated')).toBeVisible({ timeout: 10_000 });
  }

  await contextA.close();
  await contextB.close();
});
