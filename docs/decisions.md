# Decisions

The main product and architecture decisions, oldest first. When a later decision replaced an earlier one, the earlier one stays, with a note.

## June 27, 2026: first design

### 1. Build a web app first

- **Decision:** a web app that can be added to a phone's home screen.
- **Why:** people have to be able to vote from a link or QR code without installing anything.
- **Rejected:** Flutter, because its web build is heavy for someone who just wants to vote. Native only, because it needs an install.

### 2. Use Firebase

- **Decision:** Firestore, Auth, Hosting and Cloud Functions.
- **Why:** live updates come built in, Google and anonymous sign-in are easy, and it all runs locally in emulators.
- **Rejected:** Supabase, which would have meant learning another platform at the same time.
- **Later:** decision 15 removed Cloud Functions.

### 3. Cap the ballot at six

- **Decision:** after merging duplicates, keep at most six options, ranked by number of nominations.
- **Why:** comparisons grow quickly. Six options need 15 sliders, and eight need 28.

### 4. Leave restaurant logos for later

- **Decision:** ship the core loop with names and emoji first.
- **Why:** a working app matters more than logos.
- **Later:** logos were added using a free service that has since shut down. See [issue 27](https://github.com/mikesnowbie/NomNominate/issues/27).

### 5. Use Next.js

- **Decision:** Next.js with TypeScript, on Firebase Hosting.
- **Why:** one codebase for the host's dashboard and the voting pages.
- **Later:** replaced by decision 14.

### 6. Share plain links

- **Decision:** share links like `/s/{sessionId}` and generate QR codes in the browser.
- **Why:** Firebase Dynamic Links was being shut down, and a plain link needs no extra service.

### 7. Google for hosts, anonymous for guests

- **Decision:** hosts sign in with Google. Guests get an anonymous account and pick a nickname.
- **Why:** hosts need to keep their sessions and saved restaurants. Guests need to get in fast. An anonymous account still gives each guest an ID that the security rules can check.
- **Later:** email and password sign-in for hosts was planned, then dropped. Decision 17 enforces the Google requirement.

### 8. Use geometric means for the scoring

- **Decision:** use the geometric mean for each voter's priorities and for combining the group, and show each voter how consistent they are.
- **Why:** it's a standard AHP approach, and it keeps one extreme voter from dominating as much. The [method](ahp-method.md) has the details.
- **Later:** decision 13 added weights for inconsistent voters.

### 9. Narrow automatically when possible

- **Decision:** if the nominations fit the cap, voting opens right away. If not, the host confirms the ballot.
- **Why:** small groups don't need an extra step. Bigger lists need a person to choose.

### 10. Keep votes private

- **Decision:** guests can see who has voted, but not how.
- **Why:** it avoids peer pressure and strategic voting.
- **Later:** since decision 15, the host's browser reads every ballot to calculate the result. The app doesn't show them to the host.

### 11. Break ties in a fixed order

- **Decision:** most nominations wins, then the earliest nomination, then a coin flip.
- **Why:** it's fair, and the last step fits the tone.
- **Later:** the middle step still isn't built. See [issue 36](https://github.com/mikesnowbie/NomNominate/issues/36).

### 12. One production project, with automated checks from the start

- **Decision:** run one Firebase project, check every pull request, give each one a preview site, and deploy on merge.
- **Why:** a second project is too much upkeep at this size, but adding automation later is harder.
- **Later:** preview sites were removed with decision 14. See [issue 51](https://github.com/mikesnowbie/NomNominate/issues/51).

### 13. Count inconsistent voters less

- **Decision:** voters with a consistency ratio above 0.10 still count, with a lower weight.
- **Why:** it respects the method without throwing anyone's vote away.
- **Rejected:** counting everyone equally, which ignores consistency. Rejecting inconsistent votes, which isn't fun.

## July 2, 2026: simplify

### 14. Replace server rendering with a static app

- **Decision:** move from Next.js to a static app built with Vite and React Router.
- **Why:** every page already ran in the browser. The server-rendering setup caused repeated failed deploys and tied the Next.js version to the deploy tool. Static hosting removes that whole kind of failure.
- **Rejected:** exporting static pages from Next.js. It can't build pages for session IDs that don't exist yet, and an earlier workaround caused display errors ([`e2784ea`](https://github.com/mikesnowbie/NomNominate/commit/e2784ea), [`c425ab0`](https://github.com/mikesnowbie/NomNominate/commit/c425ab0)).

### 15. Move the server logic into the host's browser

- **Decision:** narrowing, ballot confirmation and tabulation run in the host's browser. The security rules allow only the host to save them.
- **Why:** all three only ran when the host pressed a button. The new risk is a host tampering with their own session, which is acceptable for picking a restaurant.

### 16. Keep the tests in proportion

- **Decision:** unit tests for the logic, a browser test of the full loop against local emulators, and a small check of the live site after each deploy.
- **Why:** the old browser tests ran against the live site, needed a special sign-in page, and were the main reason checks failed.
- **Later:** security rule tests and browser tests for past bugs were added in December.

## December 2026: get ready to go public

### 17. Tighten access before publishing

- **Decision:** only a Google account can create a session, only the host can list their sessions, and guests can nominate only as themselves.
- **Why:** publishing the code invites strangers to a live app. Before this, any guest could list every session or submit nominations under someone else's ID.

### 18. Limit how much one person can create

- **Decision:** each host can start five sessions a day, and each person can add 20 nominations to a session. The security rules enforce both.
- **Why:** the app is open to anyone with a Google account, and the database charges by use. Five sessions covers every meal in a day with room to spare.
- **How:** each new session has to be counted in the same write, and nominations have numbered IDs.
- **Exception:** accounts listed in `unlimitedHosts` can start any number of sessions, so development and testing never hit the limit. The list can only be changed in the Firebase console.
- **Not covered:** the number of guests in a session, or one person using several accounts.
