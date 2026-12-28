import { createSession, expect, join, submitNomination, submitVote, T, test } from './helpers';

/**
 * Full decision loop against the local Auth + Firestore emulators:
 * create → join → nominate → narrow (auto) → vote → tabulate → result.
 */
test('full decision loop: create → join → nominate → vote → result', async ({ newPerson }) => {
  const creator = await newPerson();
  const voter = await newPerson();
  const sessionPath = await createSession(creator);

  // Deep-link join in a fresh context proves the SPA rewrite path.
  await join(voter, sessionPath, 'TacoLover');

  await submitNomination(voter, 'Pizza');
  await creator.goto(`${sessionPath}/nominate`);
  await submitNomination(creator, 'Tacos');

  // 2 unique options ≤ cap → voting opens without curation
  await creator.getByRole('button', { name: 'Start voting →' }).click();
  await submitVote(creator);
  await submitVote(voter);

  await creator.getByRole('button', { name: 'Tabulate results →' }).click();
  for (const page of [creator, voter]) {
    await expect(page.getByText('🏆 Winner!')).toBeVisible(T);
    await expect(page.getByText('2 voters participated')).toBeVisible(T);
  }
});
