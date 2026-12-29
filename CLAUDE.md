# NomNominate: context for coding agents

A deliberately overengineered web app that helps a group pick a restaurant using the Analytic Hierarchy Process (AHP). The joke is the overkill. The math has to be right.

Start with `README.md` for what works and what doesn't. Then read the doc that covers your change:

- `docs/architecture.md`: how the pieces fit, who can do what, and how releases work
- `docs/ahp-method.md`: the scoring spec that `web/src/lib/ahp.ts` must follow
- `docs/local-testing.md`: how to test by hand on the emulators, with expected results
- `docs/decisions.md`: why things are the way they are
- `docs/plans/`: past plans, which record what was true at the time

## Where things are

| Area | Location |
|---|---|
| Pages | `web/src/routes/` |
| Scoring | `web/src/lib/ahp.ts`, `web/src/lib/tabulateCore.ts` |
| Narrowing, confirming and tabulating | `web/src/lib/orchestration.ts` |
| Access control | `firestore.rules` |
| Hosting and caching | `firebase.json` |
| CI and deploys | `.github/workflows/` |

## Commands

Run these from the repo root:

```bash
npm run dev          # app on localhost:5173, needs web/.env.local
npm run emulators    # local Auth and Firestore
npm run lint
npm run typecheck
npm test             # unit tests
npm run test:rules   # security rules, starts its own emulator
npm run test:e2e     # browser tests, starts its own emulators
```

Stop `npm run emulators` before the last two, because they use the same ports.

## Working rules

- Changes go through a pull request. Merging anything other than docs deploys to production.
- There is no server code. Session logic runs in the host's browser, so `firestore.rules` is the only thing that stops someone from misusing the database. Any change to the rules needs a test for what is allowed and what is denied.
- Guests are signed in anonymously. A signed-in user isn't always a host: `useAuthContext()` returns a user only for Google accounts.
- Participants write nominations and ballots, so treat both as untrusted input.
- Fix bugs with a test that fails first.
- The backlog is in GitHub Issues. Link the issue from the pull request.
- Keep TypeScript below 6.1 until `typescript-eslint` supports newer versions.

## Easy to get wrong

- `VITE_*` values are baked in when the app is built. Changing them later has no effect.
- Nudging and restaurant logos look finished but don't work (issues 27 and 28).
- In the browser tests, wait for the emulator's sign-in window to finish loading before clicking. Its buttons do nothing until then.
