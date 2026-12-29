# NomNominate

**Overengineered restaurant decisions for hangry groups.**

"Where do you want to eat?" "I don't care." NomNominate settles it with the [Analytic Hierarchy Process](docs/ahp-method.md) (AHP), a decision method normally used for much bigger choices than tacos or pizza. The joke is the overkill. The math is real, and it's tested.

**Try it:** [nomnominate.web.app](https://nomnominate.web.app). Hosts sign in with Google. Everyone else joins from a link or QR code with just a nickname.

> **Status: work in progress.** You can run a full decision from start to finish today. Some parts are rough or missing, and they're [listed below](#whats-not-finished).

| Nominate | Vote | Eat |
|---|---|---|
| <img src="docs/images/nominate.png" width="250" alt="Nomination screen with two restaurants entered"> | <img src="docs/images/vote.png" width="250" alt="Voting screen with sliders comparing pairs of restaurants"> | <img src="docs/images/result.png" width="250" alt="Result screen showing the winner, confetti, and ranked scores"> |

## How it works

1. **Create.** The host starts a session and shares the link or QR code.
2. **Join.** Friends and family pick a nickname. There's no account or install.
3. **Nominate.** Everyone picks from the host's saved restaurants or adds up to three of their own.
4. **Narrow.** Duplicates are merged. If more than six are left, the host reviews the final ballot.
5. **Vote.** Each person compares the options two at a time, using sliders.
6. **Tabulate.** The app turns each person's comparisons into scores, checks how consistent they are, and combines the group. If your taste is chaotic, your vote still counts, just a little less.

## What works

- The full loop above, updating live on everyone's screen
- Duplicate merging, and host review when there are too many nominations
- AHP scoring with consistency checks and down-weighting
- Rejoining where you left off, as long as your browser is still signed in
- Skipping the vote when there's only one option
- Saved restaurants for hosts

## What's not finished

These are the gaps you're most likely to notice:

- Nudging someone only shows a message on your own screen ([#28](https://github.com/mikesnowbie/NomNominate/issues/28)).
- Restaurant logos never load, so you'll see emoji instead ([#27](https://github.com/mikesnowbie/NomNominate/issues/27)).
- When there are too many nominations, ties for the last spot are cut before the host sees them ([#25](https://github.com/mikesnowbie/NomNominate/issues/25)).
- Closing a session hides its results ([#29](https://github.com/mikesnowbie/NomNominate/issues/29)).
- A lost connection doesn't show a message ([#35](https://github.com/mikesnowbie/NomNominate/issues/35)).

## What's next

The backlog is in [GitHub Issues](https://github.com/mikesnowbie/NomNominate/issues), grouped into [milestones](https://github.com/mikesnowbie/NomNominate/milestones):

- **Phase 1:** make the core loop solid
- **Phase 2:** restaurant logos and info
- **Phase 3:** polish, edge cases and more silliness

## Architecture

NomNominate is a static React app that talks directly to Firebase. There's no server code.

| Part | What it uses |
|---|---|
| App | React, TypeScript, Vite, Tailwind CSS |
| Data and live updates | Cloud Firestore |
| Sign-in | Firebase Auth: Google for hosts, anonymous for guests |
| Access control | [Firestore security rules](firestore.rules) |
| Scoring | [`ahp.ts`](web/src/lib/ahp.ts), a module with no dependencies |

### Why it changed

The first version used Next.js with server rendering and Cloud Functions. The pages didn't need a server, but the hosting setup tied the Next.js version to the deploy tool, and deploys kept failing. The server functions only ran when the host pressed a button.

So I dropped both. The app became static files, and the scoring moved into the host's browser. The tradeoff is that a host could tamper with the results of their own session. For picking a restaurant, I'm fine with that.

More detail: [architecture](docs/architecture.md) and [decisions](docs/decisions.md).

## How it was built

I designed the product, and AI coding agents wrote the code under my direction. I judge the results by behavior, tests and architecture. The process follows [compound engineering](https://github.com/EveryInc/compound-engineering-plugin): plan, build, review, then write down what was learned. The trail is in this repo:

- **Plans come first.** The [original roadmap](docs/plans/2026-06-28-001-feat-nomnominate-remaining-roadmap-plan.md), the [move off the server](docs/plans/2026-07-02-001-refactor-simplify-architecture-plan.md) and the [work to make this repo public](docs/plans/2026-12-26-001-chore-public-readiness-plan.md) each have one.
- **Reviews lead to commits.** Findings are numbered, and the fixes say which ones they address, as in [`3645a17`](https://github.com/mikesnowbie/NomNominate/commit/3645a17) and [`587a748`](https://github.com/mikesnowbie/NomNominate/commit/587a748).
- **Big changes go through pull requests.** [Pull request 2](https://github.com/mikesnowbie/NomNominate/pull/2) replaced the architecture.
- **Every pull request is checked.** GitHub Actions runs lint, type checks, unit tests, security rule tests and browser tests of the full loop. Merging code to `main` deploys it, then checks that the live site starts.

## Run it locally

You need Node.js 24.12 or later, and Java 25 or later for the Firebase emulators. You don't need a Firebase account.

```bash
npm ci
cp web/.env.example web/.env.local
```

Start the emulators in one terminal:

```bash
npm run emulators
```

Start the app in another, then open [localhost:5173](http://localhost:5173):

```bash
npm run dev
```

The Google sign-in window is a local stand-in, so you can make up an account.

To run the tests, stop the emulators first, because the last two start their own:

```bash
npm test
npm run test:rules
npx -w web playwright install chromium
npm run test:e2e
```

The [local testing guide](docs/local-testing.md) has a full session you can play through by hand, with the scores to expect.

## License

[MIT](LICENSE)
