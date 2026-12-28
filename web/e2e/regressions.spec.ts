import {
  createSession,
  expect,
  expectNominated,
  expectVoted,
  join,
  seedDocument,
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

test('limits explain themselves: sessions per day and nominations per person', async ({ newPerson }) => {
  const host = await newPerson();
  const firstPath = await createSession(host);
  const uid = await host.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) ?? '{}').participantId as string,
    `nomnominate_session_${firstPath.split('/').pop()}`
  );

  // 21 saved restaurants, one more than a person can nominate.
  await seedDocument(`users/${uid}`, {
    standardOptions: {
      arrayValue: {
        values: Array.from({ length: 21 }, (_, i) => ({
          mapValue: { fields: { id: { stringValue: `s${i}` }, name: { stringValue: `Diner ${i}` } } },
        })),
      },
    },
  });
  await host.goto('/app/session/new');
  await host.getByRole('button', { name: 'Create NomNomination' }).click();
  await expect(host.getByRole('heading', { name: 'Your NomNomination is live!' })).toBeVisible(T);
  const secondPath = new URL((await host.locator('code').textContent())!.trim()).pathname;

  await host.goto(`${secondPath}/nominate`);
  const options = host.getByRole('button', { name: /Diner \d+$/ });
  await expect(options).toHaveCount(21, T);
  for (const option of await options.all()) await option.click();
  await expect(host.getByText('You can nominate up to 20 places. Remove 1 to continue.')).toBeVisible();
  const submit = host.getByRole('button', { name: 'Submit nominations' });
  await expect(submit).toBeDisabled();
  await options.first().click();
  await submit.click();
  await expectNominated(host);

  await seedDocument(`hostLimits/${uid}`, {
    windowStart: { timestampValue: new Date(Date.now() - 60_000).toISOString() },
    count: { integerValue: '20' },
    lastSessionId: { stringValue: 'old' },
  });
  await host.goto('/app/session/new');
  await host.getByRole('button', { name: 'Create NomNomination' }).click();
  await expect(host.getByText(/^You've started 20 NomNominations in a day, .* another after .+\.$/)).toBeVisible(T);
});
