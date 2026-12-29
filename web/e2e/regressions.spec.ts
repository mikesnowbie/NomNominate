import {
  createSession,
  deleteDocument,
  expect,
  expectNominated,
  expectVoted,
  holdWrites,
  join,
  seedDocument,
  signInAsHost,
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
    count: { integerValue: '5' },
    lastSessionId: { stringValue: 'old' },
  });
  await host.goto('/app/session/new');
  await host.getByRole('button', { name: 'Create NomNomination' }).click();
  await expect(host.getByText(/^You've started 5 NomNominations in a day, .* another after .+\.$/)).toBeVisible(T);

  // A host on the unlimited list can carry on.
  await seedDocument(`unlimitedHosts/${uid}`, { note: { stringValue: 'test' } });
  await host.getByRole('button', { name: 'Create NomNomination' }).click();
  await expect(host.getByRole('heading', { name: 'Your NomNomination is live!' })).toBeVisible(T);
});

test('nominations and votes are confirmed only once they are saved', async ({ newPerson }) => {
  const host = await newPerson();
  const guest = await newPerson();
  const sessionPath = await createSession(host);
  await host.goto(`${sessionPath}/nominate`);
  await submitNomination(host, 'Tacos');
  await join(guest, sessionPath, 'TacoLover');

  /** Holds the guest's writes back while they submit, then lets them through. */
  const submitSlowly = async (button: string, confirmation: RegExp) => {
    const release = await holdWrites(guest);
    await guest.getByRole('button', { name: button }).click();
    await expect(guest.getByRole('button', { name: 'Submitting…' })).toBeVisible(T);
    // Long enough for the browser's local copy to reach the page.
    await guest.waitForTimeout(500);
    await expect(guest.getByRole('heading', { name: confirmation })).toBeHidden();
    release();
    await expect(guest.getByRole('heading', { name: confirmation })).toBeVisible(T);
  };

  await guest.locator('#free-text-0').fill('Pizza');
  await submitSlowly('Submit nominations', /re in!/);
  await host.getByRole('button', { name: 'Start voting →' }).click();
  await expect(guest.getByRole('heading', { name: 'Cast your vote' })).toBeVisible(T);
  await submitSlowly('Submit my vote', /Your vote is in!/);
});

test('a slow save does not erase the next restaurant being typed', async ({ newPerson }) => {
  const host = await newPerson();
  await signInAsHost(host);
  await host.goto('/app/standard-options');
  const name = host.getByPlaceholder('Restaurant name');
  const emoji = host.getByPlaceholder('Emoji');
  await expect(name).toBeVisible(T);

  const release = await holdWrites(host);
  await name.fill('First');
  await host.getByRole('button', { name: 'Add' }).click();
  await expect(host.getByRole('listitem').filter({ hasText: 'First' })).toBeVisible(T);
  await name.fill('Second');
  await emoji.fill('🍕');

  const saved = host.waitForResponse(/Firestore\/Write\/channel/);
  release();
  await saved;
  // Long enough for the page to hear that the save finished.
  await host.waitForTimeout(1000);
  await expect(name).toHaveValue('Second');
  await expect(emoji).toHaveValue('🍕');

  await host.getByRole('button', { name: 'Add' }).click();
  await expect(host.getByRole('listitem').filter({ hasText: '🍕 Second' })).toBeVisible(T);
  await expect(name).toHaveValue('');
});

test('restaurants that fail to save or be removed are reported and not lost', async ({ newPerson }) => {
  const host = await newPerson();
  const sessionPath = await createSession(host);
  const uid = await host.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) ?? '{}').participantId as string,
    `nomnominate_session_${sessionPath.split('/').pop()}`
  );
  await seedDocument(`users/${uid}`, {
    standardOptions: {
      arrayValue: {
        values: [{ mapValue: { fields: { id: { stringValue: 's1' }, name: { stringValue: 'Diner' } } } }],
      },
    },
  });
  await host.goto('/app/standard-options');
  const name = host.getByPlaceholder('Restaurant name');
  const emoji = host.getByPlaceholder('Emoji');
  const add = host.getByRole('button', { name: 'Add' });
  const diner = host.getByRole('listitem').filter({ hasText: 'Diner' });
  await expect(diner).toBeVisible(T);
  // Without the host's record, every save to it fails.
  await deleteDocument(`users/${uid}`);

  await name.fill('First');
  await emoji.fill('🌮');
  await add.click();
  await expect(host.getByText("Couldn't save First. Please try again.")).toBeVisible(T);
  await expect(name).toHaveValue('First');
  await expect(emoji).toHaveValue('🌮');
  await expect(add).toBeEnabled();

  // Two fail while a third is being typed: both are named, and the typing stays.
  const release = await holdWrites(host);
  await add.click();
  await expect(host.getByText("Couldn't save")).toBeHidden();
  await name.fill('Second');
  await add.click();
  await name.fill('Third');
  release();
  await expect(host.getByText("Couldn't save First, Second. Please try again.")).toBeVisible(T);
  await expect(name).toHaveValue('Third');
  await expect(emoji).toHaveValue('');

  // Retrying one leaves the other's message up.
  const releaseRetry = await holdWrites(host);
  await name.fill('First');
  await add.click();
  await expect(host.getByText("Couldn't save Second. Please try again.")).toBeVisible(T);
  releaseRetry();
  await expect(host.getByText("Couldn't save Second, First. Please try again.")).toBeVisible(T);

  await diner.getByRole('button', { name: 'Remove' }).click();
  await expect(host.getByText("Couldn't remove Diner. Please try again.")).toBeVisible(T);
  await expect(diner).toBeVisible();
});
