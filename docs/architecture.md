# Architecture

NomNominate is a static single-page app that talks directly to Firebase. There's no server code. [Decisions 14 and 15](decisions.md#14-replace-server-rendering-with-a-static-app) explain how it got here.

## The pieces

| Layer | Choice |
|---|---|
| App | React and TypeScript, built with Vite, with React Router for pages |
| Hosting | Firebase Hosting, static files only |
| Database | Cloud Firestore, with live listeners |
| Sign-in | Firebase Auth: Google for hosts, anonymous for guests |
| Access control | Firestore security rules |
| Session logic | Runs in the host's browser |
| QR codes | Generated in the browser |

```mermaid
flowchart LR
  Guest["Guest's browser"]
  Host["Host's browser<br/>narrows the ballot and tabulates"]
  Hosting["Firebase Hosting<br/>static files"]
  Auth["Firebase Auth"]
  Rules{{"Security rules"}}
  DB[("Cloud Firestore")]
  Hosting --> Guest
  Hosting --> Host
  Guest --> Auth
  Host --> Auth
  Guest <--> Rules
  Host <--> Rules
  Rules <--> DB
```

## Why there's no server

Every page already ran in the browser, so server rendering added work without adding anything for users. The three Cloud Functions only ran when the host pressed a button, so they moved into the app as [`orchestration.ts`](../web/src/lib/orchestration.ts).

- **Trust:** only the host can change a session, and the security rules enforce that. A host could still tamper with the results of their own session, which is an accepted risk here.
- **Double clicks:** the final result is saved in a transaction that first checks that voting is still open. Two clicks can't save two different results.
- **One copy of the math:** [`ahp.ts`](../web/src/lib/ahp.ts) used to exist in three places. Now there's one.

## Who can do what

The [security rules](../firestore.rules) and [their tests](../web/rules/firestore.rules.test.ts) are the full reference. In short:

- Only a Google account can create a session, up to five a day. Accounts listed in `unlimitedHosts` have no limit, and only the project owner can add one.
- Anyone signed in, including guests, can open a session if they have its ID. Only the host can list their sessions.
- Guests can nominate only as themselves, only after joining, and only while nominations are open. Each person can add up to 20 per session.
- Guests can read only their own ballot. The host's browser can read all of them, because it calculates the result.

The rules don't yet limit which session fields a host can change ([issue 50](https://github.com/mikesnowbie/NomNominate/issues/50)).

## Pages

| Path | Purpose | Who |
|---|---|---|
| `/` | Redirects to `/app` | Anyone |
| `/app` | Dashboard, or the sign-in screen | Host |
| `/app/standard-options` | Saved restaurants | Host |
| `/app/session/new` | Create a session | Host |
| `/app/session/:id` | Share link, progress and ballot review | Host |
| `/s/:sessionId` | Join with a nickname | Guest |
| `/s/:sessionId/nominate` | Nominate | Guest and host |
| `/s/:sessionId/vote` | Vote | Guest and host |
| `/s/:sessionId/result` | Winner and scores | Guest and host |

Hosting sends every path outside `/assets` to `index.html`, so shared links and page refreshes work. Browsers check for a new version of the page on every visit, while the versioned files under `/assets` are cached for a year. The first address, `nomnominate-prod.web.app`, redirects to `nomnominate.web.app` and still handles the Google sign-in window.

## Environments and releases

- **Local:** the Firebase emulators stand in for Auth and Firestore.
- **Production:** one Firebase project. There's no staging site or preview site per pull request yet ([issue 51](https://github.com/mikesnowbie/NomNominate/issues/51)).
- **Pull requests:** GitHub Actions runs every check in the table below except the live check.
- **Merges to `main`:** GitHub Actions runs the unit tests, builds the app, deploys the site and security rules, then runs the live check. Changes to docs alone don't deploy.

## Tests

| Kind | What it covers | Where |
|---|---|---|
| Unit | Scoring, narrowing, tabulation and ballot checks | `web/src/lib/*.test.ts` |
| Security rules | Who can read and write what | `web/rules/` |
| Browser | The full loop and past bugs, against the emulators | `web/e2e/` |
| Live check | The site starts and caching is right, without signing in | `web/e2e-prod/` |
