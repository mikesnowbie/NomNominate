import {
  createSession,
  expect,
  expectNominated,
  expectVoted,
  join,
  submitNomination,
  submitVote,
  T,
  test,
} from './helpers';

test('rejoining keeps progress while nominating and voting', async ({ newPerson }) => {
  const host = await newPerson();
  const guest = await newPerson();
  const sessionPath = await createSession(host);
  await join(guest, sessionPath, 'TacoLover');
  await submitNomination(guest, 'Pizza');

  // Same signed-in identity, but the browser has lost its stored session.
  const reopen = async () => {
    await guest.evaluate(() => localStorage.clear());
    await guest.goto(sessionPath);
  };

  await reopen();
  await expectNominated(guest);

  // The host's own record survives opening the guest link without a stored session.
  await host.goto(`${sessionPath}/nominate`);
  await submitNomination(host, 'Tacos');
  await host.evaluate(() => localStorage.clear());
  await host.goto(sessionPath);
  await expectNominated(host);
  await host.getByRole('button', { name: 'Start voting →' }).click();

  await submitVote(guest);
  await reopen();
  await expectVoted(guest);
  await expect(host.getByText('1 of 2 voted')).toBeVisible(T);
});

test('a guest sees the Google sign-in screen, not the host dashboard', async ({ newPerson }) => {
  const host = await newPerson();
  const guest = await newPerson();
  await join(guest, await createSession(host), 'TacoLover');
  await expect(guest.getByRole('heading', { name: 'Nominate' })).toBeVisible(T);

  for (const path of ['/app', '/app/session/new', '/app/standard-options']) {
    await guest.goto(path);
    await expect(guest.getByRole('button', { name: 'Sign in with Google' })).toBeVisible(T);
    await expect(guest).toHaveURL(/\/app$/);
  }
});

test('one option skips voting and goes straight to the result', async ({ newPerson }) => {
  const host = await newPerson();
  const guest = await newPerson();
  const sessionPath = await createSession(host);
  await join(guest, sessionPath, 'TacoLover');
  await host.goto(`${sessionPath}/nominate`);
  await submitNomination(host, 'Pizza');
  await host.getByRole('button', { name: 'Start voting →' }).click();

  for (const page of [host, guest]) {
    await expect(page.getByText('🏆 Winner!')).toBeVisible(T);
    await expect(page.getByText('Only one option. Easy choice!')).toBeVisible();
    await expect(page.getByText(/voters? participated/)).toHaveCount(0);
  }
});
