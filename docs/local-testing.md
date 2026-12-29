# Local testing

How to check that NomNominate works on your own computer, without touching the live site or its data. There are two ways: run the automated tests, or play through a session by hand. Do both for a change to sign-in, sessions, voting or scoring.

## Before you start

You need Node.js 24.12 or later, Java 25 or later, and an internet connection. The local sign-in window loads its buttons from the web, so it doesn't work offline.

Set up once, from the repo root:

```bash
npm ci
```

```bash
cp -n web/.env.example web/.env.local
```

```bash
npx -w web playwright install chromium
```

`cp -n` won't replace a `web/.env.local` you already have. Every setting in that file must start with `VITE_`, because the app ignores any other name.

**Check this first:** `web/.env.local` must contain `VITE_USE_EMULATORS=true` and `VITE_FIREBASE_PROJECT_ID=demo-nomnominate`. The first setting sends the app to the emulators, which are stand-ins for Firebase that run on your computer. With real project settings and no emulators, your testing would change live data. If you edit the file, restart `npm run dev`.

## Automated tests

Stop `npm run emulators` first, because the last two commands start their own on the same ports. Run those two one at a time.

| Command | What it checks |
|---|---|
| `npm run lint` and `npm run typecheck` | Code problems that don't need the app running |
| `npm test` | Scoring, merging duplicates, and tabulating |
| `npm run test:rules` | Who can read and write what |
| `npm run test:e2e` | Host sign-in, a full session, and past bugs, in a real browser |

The browser tests don't cover trimming a ballot that's too long, or votes other than "equal". The session below does.

## Play through a session

### 1. Start everything

In one terminal:

```bash
npm run emulators
```

In a second terminal:

```bash
npm run dev
```

Then open [localhost:5173](http://localhost:5173). To look at the test data, open the emulator dashboard at [localhost:4000](http://localhost:4000).

### 2. Set up three people

Each person needs a separate browser, because tabs in the same browser share one sign-in. For example:

- **Host:** a normal window
- **Ana:** a private window
- **Ben:** a different browser

Phones can't join a local session. The app and the emulators only answer on your computer.

### 3. Sign in as the host

1. Select **Sign in with Google**. A local stand-in opens, not the real Google page.
2. Select **Add new account**, type a made-up email and name, then select **Sign in with Google.com**. If the buttons do nothing, wait for the window to finish loading.
3. Check that the dashboard welcomes you by that name.
4. Sign out, then sign in again. Your made-up account should be in the list.

### 4. Create the session and join

1. As the host, open **Manage your restaurants** and add Taco Town and Pizza Palace. Wait for the name box to empty before typing the second one.
2. Go back and select **Start a NomNomination**, then **Create NomNomination**. Check that a link and QR code appear.
3. Open the link as Ana and as Ben, and join with those nicknames.
4. Check that both names appear on the host's screen without a refresh.

### 5. Nominate

Select **I'm ready — start nominating** as the host, then submit these:

| Person | Nominations |
|---|---|
| Host | Taco Town and Pizza Palace from the list, plus Sushi Spot |
| Ana | taco town (lowercase), Burger Barn, Thai Time |
| Ben | Pizza Palace from the list, plus Curry Corner and Noodle Nook |

That's eight different places, two more than the ballot allows.

### 6. Trim the ballot

1. As the host, select **Start voting**, then **Curate ballot**.
2. Check that six places are listed, and that Taco Town and Pizza Palace each show two nominations. The capital letters shouldn't matter.
3. Check that Ana and Ben see "The chef is finalizing the menu".
4. Keep only Taco Town, Pizza Palace and Burger Barn, then select **Confirm ballot**.

Thai Time is missing from the list. That's a known bug ([issue 25](https://github.com/mikesnowbie/NomNominate/issues/25)).

### 7. Vote

Move each slider the given number of steps toward the winner of the pair. Press Tab until a slider is selected, then press the left or right arrow key once per step. Clicking a slider also moves it, so if you click, bring it back to "Equal preference" before counting. Each side has eight steps.

| Pair | Host | Ana | Ben |
|---|---|---|---|
| Taco Town and Pizza Palace | Taco, 2 steps | Pizza, 1 step | Taco, 8 steps |
| Pizza Palace and Burger Barn | Pizza, 2 steps | Pizza, 3 steps | Pizza, 8 steps |
| Taco Town and Burger Barn | Taco, 8 steps | Taco, 1 step | Burger, 8 steps |

Before submitting, the host and Ana should see "Your preferences are consistent". Ben contradicts himself on purpose, so he should see "Your taste is chaotic".

### 8. Check the result

As the host, select **Tabulate results**. All three screens should show the same thing:

| Place | Score |
|---|---|
| Taco Town (winner) | 48.6% |
| Pizza Palace | 39.8% |
| Burger Barn | 11.6% |

It should also say "3 voters participated". These scores come from the [scoring spec](ahp-method.md), worked out separately from the app. If yours differ, check the slider steps first, then the scoring code.

### 9. Close and clean up

1. As the host, select **Close NomNomination**. Everyone should see that it's closed, and it should disappear from the host's dashboard.
2. Press Control-C in both terminals. Stopping the emulators deletes all the test accounts and sessions.

## Things that look wrong but aren't new

- Logos never load, so you'll see emoji and "Failed to load resource" errors in the browser console ([issue 27](https://github.com/mikesnowbie/NomNominate/issues/27)).
- Nudge says it sent something, but it didn't ([issue 28](https://github.com/mikesnowbie/NomNominate/issues/28)).
- Closing a session hides its result ([issue 29](https://github.com/mikesnowbie/NomNominate/issues/29)).
- A host can start five sessions a day, even locally. To keep going, sign in with another made-up account or restart the emulators.

## If something doesn't work

| Problem | Try this |
|---|---|
| A port is already in use | Stop the other copy of the emulators or the app. |
| The app opens but sign-in fails | Check that the emulators are running and that `web/.env.local` has the two settings above. |
| Sign-in or a session acts strangely after you restart the emulators | Your browser remembers an account that no longer exists. Clear the site data for `localhost:5173`, or use a new private window. |
| The sign-in window's buttons do nothing | Wait for it to finish loading, and check your internet connection. |
