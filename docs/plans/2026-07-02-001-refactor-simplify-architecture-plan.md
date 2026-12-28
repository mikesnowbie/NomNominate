---
title: Simplify NomNominate to a Static SPA with Client-Side Orchestration
type: refactor
date: 2026-07-02
artifact_contract: ce-unified-plan/v1
artifact_readiness: implementation-ready
product_contract_source: ce-plan-bootstrap
execution: code
---

# Simplify NomNominate to a Static SPA with Client-Side Orchestration

## Goal Capsule

- **Objective:** Replace the failing SSR/Cloud Functions architecture with a radically simpler one — a static single-page app on Firebase Hosting talking directly to Firestore — so that both the CI/CD pipeline and the production app work end-to-end. Preserve all existing product behavior (the full decision loop, branding, AHP math, edge cases).
- **Authority:** Mike Snow (owner). Owner has explicitly authorized aggressive simplification, including changing the architecture outlined in `design/01-architecture.md`; design docs must be updated to match.
- **Stop conditions:** Any change that alters the AHP math spec in `design/03-ahp-method.md`, changes the shareable URL scheme (`/s/{sessionId}`), requires a Firestore data migration, or introduces billing requires owner confirmation.
- **Execution profile:** Multi-unit, sequential with limited parallelism (see dependency graph). **Merge strategy: all units land on a single integration branch, merged to `main` exactly once after U7 is complete.** The current `deploy.yml` runs `npm test -w packages/ahp` and deploys `--only hosting,functions` with the webframeworks experiment — incremental merges between U1 and U7 would leave `main` with a deploy workflow that hard-fails against deleted workspaces or attempts an SSR deploy of a repo with no Next build. CI must be green at U7 before U9 production verification.
- **Tail ownership:** Owner confirms the production app works with a real-device family test after U9.

---

## Product Contract

### Summary

NomNominate's product behavior is complete and works well against the local emulator. The architecture around it does not survive contact with production: the `firebase-tools` webframeworks (SSR) deploy caused a week of failed deploys and forced brittle workarounds (Next pinned to 15.2.9, hoisting hacks), and even now that deploys succeed, the production app fails its own E2E creator flow and the pipeline has never completed green. The fix is not more patches — it is removing the moving parts that keep breaking: SSR hosting, Cloud Functions, a 4-workspace monorepo with the AHP module copied three times, and an 11-test two-browser Playwright suite running against live production.

Target architecture: **a static Vite + React SPA on plain Firebase Hosting, Firestore with security rules, and client-side orchestration run by the creator's browser.** One AHP module, one workspace that matters, a test suite proportionate to the app.

### Requirements

**Working production and pipeline**

- R1. The full decision loop (create → join → nominate → narrow → vote → tabulate → result) completes in production with no errors.
- R2. The deploy workflow (push to `main`) completes green end-to-end: build → deploy → post-deploy smoke check.
- R3. The PR workflow completes green: lint, typecheck, unit tests, build, and one emulator-based end-to-end smoke test.

**Architecture simplification**

- R4. No SSR, no `FIREBASE_CLI_EXPERIMENTS: webframeworks`, no Cloud Functions in the deployed system. Hosting serves only static files; all logic runs in the browser against Firestore.
- R5. Exactly one copy of the AHP module exists in the repo, with its existing unit test suite intact.
- R6. Ballot narrowing, ballot confirmation, and results tabulation run in the creator's client, gated by Firestore security rules, producing the same session-document shapes as the current Cloud Functions (no data model change).
- R7. The npm workspace structure is reduced to the single `web` app (plus root tooling); the `functions`, `packages/ahp`, and `e2e` workspaces are removed.

**Behavior preservation**

- R8. All current pages and behaviors are preserved: landing redirect, creator dashboard, session create/lobby (QR, roster, phase controls, ballot confirm, save-winner prompt), standard options, join, nominate, vote (pairwise sliders, CR feedback), result (winner, ranked list, voterCount, coin-flip indicator, confetti), presence heartbeat, late-joiner redirect, single-option short-circuit, Clearbit logos.
- R9. The shareable URL scheme is unchanged: `/s/{sessionId}` (and sub-routes) keep working, including on hard refresh and first visit (deep link).
- R10. Local development against the Firebase emulator suite (Auth + Firestore) still works.

**Right-sized testing**

- R11. Testing consists of: unit tests (AHP + orchestration logic), one single-browser Playwright smoke spec covering the full decision loop against emulators (run in PR CI, not against production), and a trivial post-deploy HTTP check. The production-targeting E2E suite is removed.

**Documentation**

- R12. `design/01-architecture.md` is rewritten to describe the new architecture, and `design/07-decisions-log.md` records the decision and its rationale. Other design docs are touched only where they reference Cloud Functions as the executor of server-side logic.

### Scope Boundaries

**Deferred to follow-up work**

- PR preview channels (trivial to re-add on static hosting once the pipeline is stable)
- PWA offline caching depth
- Retention/cleanup of old sessions; abuse/rate limits
- Anonymous → Google account upgrade flow
- Push-notification nudges

**Outside this product's identity**

- Native app wrapper; weighted AHP criteria; maps integration; cross-session history/stats

---

## Planning Contract

### Key Technical Decisions

KTD1. **Vite + React + React Router SPA replaces Next.js.** Every page in the app is already a `'use client'` component using the Firestore SDK — SSR contributes nothing but was the direct cause of the deploy failures (webframeworks experiment → sharp/firebase-tools coupling → Next pinned at 15.2.9 → hoisting hacks). Two alternatives were rejected:
  - *Next.js static export* (`output: 'export'`): cannot statically export the dynamic `/s/[sessionId]` routes without `generateStaticParams` (session IDs are unknowable at build time); the SPA-rewrite workaround was already tried in this repo's history and produced hydration conflicts (commits `e2784ea`, `c425ab0`).
  - *Keep SSR, fix the pipeline*: the last five deploy failures and three pinned-dependency workarounds are all costs of this path; nothing in the product needs SSR.
  React Router owns client routing, so `/s/{sessionId}` deep links work with a single Hosting rewrite to `/index.html` with no hydration conflict (there is no server-rendered HTML to disagree with). The port is mechanical: `next/navigation` hooks → React Router equivalents, `NEXT_PUBLIC_*` env vars → `VITE_*`, `app/**/page.tsx` files → route components.

KTD2. **Client-side orchestration replaces Cloud Functions.** All three functions (`narrowBallot`, `confirmBallot`, `tabulateResults`) are `onCall` functions invoked explicitly from the creator's client — there are no Firestore triggers or scheduled jobs. The existing security rules already authorize everything the ported logic needs: the creator may update all session fields (`firestore.rules` session update rule) and read all ballots and nominations. The trust model is appropriate: this is a family/friends decision toy, and the threat "a malicious creator tampers with their own session's tabulation" is not worth an entire Functions deployment surface. Port the logic as pure functions into `web` and call them from the same UI actions that currently call `httpsCallable`.

KTD3. **One AHP module.** `packages/ahp/src/ahp.ts`, `web/lib/ahp.ts`, and `functions/src/ahp.ts` are identical 196-line copies. With Functions gone, the single copy lives in the web app (`web/src/lib/ahp.ts`) with the full 278-line vitest suite from `packages/ahp` moved alongside it. The `functions/src/tabulateCore.ts` pure logic and its tests move into the orchestration module the same way.

KTD4. **Testing pyramid proportionate to the app.** Unit tests (vitest in `web`): AHP math + orchestration pure logic (narrowing/dedup/cap, single-option short-circuit, tie-break selection). Integration: exactly one Playwright spec, chromium only, running the full loop (create → join → nominate → vote → result) against the local emulators in PR CI — deterministic, no live-prod dependency, no cross-test `process.env` state. Post-deploy: one read-only Playwright boot check against production — loads `/`, follows the redirect to `/app`, and asserts the dashboard shell renders with no console errors (no sign-in, no data writes). A bare HTTP 200 curl is not enough: a mis-mapped `VITE_FIREBASE_*` secret or client boot crash still serves the SPA shell with HTTP 200, which is exactly the green-pipeline/broken-prod blind spot this plan exists to remove. The two-browser production E2E suite and the `/e2e-signin` production backdoor page are deleted.

KTD5. **Firebase Hosting serves static files only.** `firebase.json` hosting config becomes `"public": "web/dist"` with a single SPA rewrite `{"source": "**", "destination": "/index.html"}`. The `functions` block, predeploy hooks, and functions emulator config are removed. Deploy is `firebase deploy --only hosting,firestore:rules,firestore:indexes` with no experiments flag and no version coupling between the web framework and firebase-tools. Note that this deploy command only *omits* functions — it never removes the three already-deployed production functions, and once `functions/` is deleted from the repo the CLI has no config to remove them from a deploy at all. U9 therefore carries an explicit one-time `firebase functions:delete` cleanup step; without it, R4 is silently unmet while every other verification passes.

KTD6. **Reuse existing GitHub secrets, remap names in the workflow.** The same Firebase web-app config values feed the build; workflows map existing `NEXT_PUBLIC_FIREBASE_*` secrets to `VITE_FIREBASE_*` env vars so no secret re-provisioning is needed.

KTD7. **No data model change, no migration.** Session/participant/nomination/ballot document shapes, the status state machine, and `firestore.rules` semantics are unchanged. Rules get only a review pass (U5), not a redesign — the one candidate tightening (restricting which session fields a creator may update) is noted as deferred hardening, since the creator-writes-everything rule is exactly what client orchestration relies on.

### High-Level Technical Design

**Target system:**

```mermaid
flowchart LR
  V[Voters: any browser] --> H[Firebase Hosting - static files only]
  C[Creator: browser] --> H
  H --> SPA[Vite + React SPA]
  SPA -->|Firestore SDK, realtime listeners| FS[(Cloud Firestore + security rules)]
  SPA -->|Firebase Auth: Google + Anonymous| AUTH[Firebase Auth]
  subgraph creator's browser only
    ORCH[orchestration.ts: narrowBallot, confirmBallot, tabulateResults + ahp.ts]
  end
  SPA --- ORCH
  ORCH -->|creator-authorized writes| FS
```

Everything inside the dashed lines used to be Cloud Functions; it becomes a module bundled into the SPA whose entry points are only reachable from creator UI controls and whose writes are enforced by the existing `creatorUid == request.auth.uid` rules.

**Unit dependency graph:**

```mermaid
flowchart TB
  U0[U0: Production failure diagnosis spike] --> U1[U1: Vite scaffold + shared lib port]
  U1 --> U2[U2: Port pages to routes]
  U2 --> U3[U3: Client-side orchestration]
  U3 --> U4[U4: Delete functions/packages/e2e, collapse workspaces]
  U3 --> U5[U5: Firestore rules review]
  U4 --> U6[U6: Emulator smoke E2E]
  U6 --> U7[U7: CI rewrite]
  U7 --> U9[U9: Production deploy + verification]
  U4 --> U8[U8: Design docs update]
  U5 --> U8
```

**State machine executor change (who runs each transition):**

| Transition | Today | Target |
|---|---|---|
| create session | client (creator) | unchanged |
| nominating → narrowing (dedupe/cap) | `narrowBallot` onCall | `orchestration.narrowBallot()` in creator client |
| confirm proposed ballot | `confirmBallot` onCall | `orchestration.confirmBallot()` in creator client |
| voting → results (AHP aggregate) | `tabulateResults` onCall | `orchestration.tabulateResults()` in creator client |
| all other phase moves | client (creator) | unchanged |

### Assumptions

- The Firebase project stays `nomnominate-prod`; existing GitHub Actions secrets (`FIREBASE_SERVICE_ACCOUNT_PROD`, `NEXT_PUBLIC_FIREBASE_*`) remain valid.
- The working theory is that the production bug behind the failing creator-flow E2E ("Share this link" never renders) is an artifact of the SSR-hosted lobby page. This theory is **checked cheaply up front by U0** (a manual diagnosis spike) rather than assumed until U9, because the only current evidence comes from the deleted-in-this-plan E2E harness (anonymous-backdoor sign-in, cross-test env state) — the failure could equally be a client or Firestore-rules bug the rewrite would carry over. U0's outcome does not gate the simplification (the pipeline failures justify it independently); it determines whether a specific client bug fix is added to this plan's scope.
- Anonymous auth remains enabled in the Firebase project (participants) and Google sign-in remains the creator path.
- Vitest is acceptable as the single unit-test runner (already used in `packages/ahp` and `functions`).

---

## Implementation Units

### Unit Index

| U-ID | Title | Key files | Depends on |
|------|-------|-----------|------------|
| U0 | Production failure diagnosis spike | — (operational) | — |
| U1 | Vite scaffold + shared lib port | `web/` (new build setup), `web/src/lib/*` | U0 |
| U2 | Port pages to React Router routes | `web/src/routes/*`, `web/src/App.tsx` | U1 |
| U3 | Client-side orchestration + single AHP module | `web/src/lib/orchestration.ts`, `web/src/lib/ahp.ts` + tests | U2 |
| U4 | Remove functions/packages/e2e; collapse workspaces | `package.json`, `firebase.json`, deleted dirs | U3 |
| U5 | Firestore rules review pass | `firestore.rules` | U3 |
| U6 | Emulator smoke E2E | `web/e2e/smoke.spec.ts`, `web/playwright.config.ts` | U4 |
| U7 | CI rewrite (PR + deploy workflows) | `.github/workflows/pr.yml`, `.github/workflows/deploy.yml` | U6 |
| U8 | Design docs update | `design/01-architecture.md`, `design/07-decisions-log.md` | U4, U5 |
| U9 | Production deploy + verification | — (operational) | U7 |

---

### U0. Production failure diagnosis spike

- **Goal:** Diagnose the actual production lobby failure before sinking eight units into the rewrite, so a non-SSR root cause is caught while it is still cheap to fold into the plan.
- **Requirements:** R1 (supporting evidence).
- **Dependencies:** None. Runs first.
- **Files:** none (operational; findings recorded in this plan's Assumptions section or the U9 approach).

**Approach:** Manually reproduce the failing creator flow on `https://nomnominate-prod.web.app` as a real Google-signed-in creator with the browser console and network tab open: sign in, create a session, and observe whether the lobby renders "Share this link". Record the concrete error (console exception, failed Firestore read, rules denial, SSR 500/hydration error). Classify the root cause: (a) SSR/hosting artifact → confirms the working theory, proceed unchanged; (b) client or Firestore-rules bug → the SPA would inherit it; add the specific fix to U2/U5's scope before starting. This spike is deliberately time-boxed (~30 minutes) and does not gate the simplification itself — the pipeline failures justify the architecture change independently.

**Test scenarios:**
- Test expectation: none — diagnostic spike; its output is a recorded root-cause classification, not code.

**Verification:** A one-paragraph diagnosis note (observed error + classification a/b) exists before U1 begins.

---

### U1. Vite scaffold + shared lib port

- **Goal:** Replace the Next.js build system in `web` with Vite + React + TypeScript + Tailwind, and port the framework-agnostic shared code unchanged.
- **Requirements:** R4, R10.
- **Dependencies:** U0 (diagnosis note recorded; outcome may add a bug fix to U2/U5 scope).
- **Files:** `web/package.json`, `web/vite.config.ts`, `web/index.html`, `web/tsconfig.json`, `web/tailwind.config.ts`, `web/postcss.config.js`, `web/src/lib/{firebase,auth,sessions,nominations,ballots,types}.ts`, `web/src/components/*`, `web/src/main.tsx`, `web/public/manifest.json`

**Approach:** Create the Vite app inside the existing `web` workspace (replace `next`/`eslint-config-next` deps with `vite`, `@vitejs/plugin-react`, `react-router-dom`; drop `next-env.d.ts`, `next.config.ts`, `web/app/`, `web/out/`). Move `web/lib/*` → `web/src/lib/*` and `web/components/*` → `web/src/components/*`. In `web/src/lib/firebase.ts`, switch env access from `process.env.NEXT_PUBLIC_*` to `import.meta.env.VITE_*` and delete the `getFunctions`/`connectFunctionsEmulator` wiring (dies with Functions). Keep the emulator connection switch (`VITE_USE_EMULATORS`). Tailwind config/content globs update to `./src/**/*.{ts,tsx}` and `./index.html`. Keep the PWA manifest as a static asset linked from `index.html`. ESLint: replace `next lint` with flat-config `eslint` + `typescript-eslint` + `eslint-plugin-react-hooks` (or the minimal equivalent) so `npm run lint -w web` still exists.

**Execution note:** This unit ends with a building shell, not a working app — `npm run build -w web` and `npm run typecheck -w web` green with a placeholder route is the done signal; page behavior arrives in U2.

**Test scenarios:**
- `npm run build -w web` produces `web/dist/index.html` and hashed assets.
- `npm run typecheck -w web` passes with the ported lib/components compiling.
- `npm run dev -w web` serves a placeholder route that initializes Firebase against emulators when `VITE_USE_EMULATORS=true` (console shows emulator connection, no runtime error).

**Verification:** Build, typecheck, and dev-server boot all green.

---

### U2. Port pages to React Router routes

- **Goal:** Every current page works identically as a React Router route in the SPA.
- **Requirements:** R8, R9.
- **Dependencies:** U1.
- **Files:** `web/src/App.tsx`, `web/src/routes/Landing.tsx`, `web/src/routes/Dashboard.tsx`, `web/src/routes/StandardOptions.tsx`, `web/src/routes/SessionNew.tsx`, `web/src/routes/SessionLobby.tsx`, `web/src/routes/Join.tsx`, `web/src/routes/Nominate.tsx`, `web/src/routes/Vote.tsx`, `web/src/routes/Result.tsx`

**Approach:** One route component per current `page.tsx`, content ported verbatim except for the framework seams: `useRouter().push/replace` → `useNavigate()`, `useParams()` (Next) → `useParams()` (React Router), `next/link` → `<Link>`, the root `app/layout.tsx` → an `App.tsx` shell rendering `<AuthProvider>` + `<Outlet>`. Route table mirrors today's URL scheme exactly: `/`, `/app`, `/app/standard-options`, `/app/session/new`, `/app/session/:id`, `/s/:sessionId`, `/s/:sessionId/nominate`, `/s/:sessionId/vote`, `/s/:sessionId/result`. The `/e2e-signin` page is intentionally not ported (KTD4). Calls to `httpsCallable` are left temporarily behind a thin `TODO(U3)` seam if needed to keep the build green — U3 replaces them.

**Patterns to follow:** Existing page components' own structure; keep Tailwind classes untouched.

**Test scenarios:**
- Full loop against emulators in dev mode: create session as Google-signed-in creator (emulator), join as anonymous participant from a second browser profile, nominate, advance, vote, see result — every screen renders and realtime roster/progress updates still stream.
- Deep link: paste `/s/{id}/vote` into a fresh tab → correct page loads (no 404, no blank).
- Hard refresh on `/app/session/{id}` → lobby reloads with session state intact.
- Late joiner during voting is redirected to the vote page; closed session shows the closed message (existing behavior preserved).

**Verification:** Manual emulator run of the full loop; `npm run build -w web` and `npm run lint -w web` green.

---

### U3. Client-side orchestration + single AHP module

- **Goal:** Port `narrowBallot`, `confirmBallot`, and `tabulateResults` into a pure orchestration module in the web app; collapse the three AHP copies to one; move all unit tests into `web`.
- **Requirements:** R5, R6, R8.
- **Dependencies:** U2.
- **Files:** `web/src/lib/orchestration.ts`, `web/src/lib/orchestration.test.ts`, `web/src/lib/ahp.ts`, `web/src/lib/ahp.test.ts`, `web/vitest.config.ts`, call sites: `web/src/routes/SessionLobby.tsx` (confirmBallot), `web/src/routes/Nominate.tsx` (narrowBallot), `web/src/routes/Vote.tsx` (tabulateResults)

**Approach:** Translate each function's admin-SDK logic to client-SDK equivalents (`getDocs` on subcollections, `updateDoc` on the session doc), preserving the exact output document shapes: `proposedBallot`/`ballotConfirmPending` from narrowing, `ballot` + `status: 'voting'` from confirmation/auto-open, `result` + `voterCount` + `tieBreakMethod` + `status: 'results'` from tabulation, including the single-option short-circuit, the empty-ballot → `status: 'closed'` + empty result path, and the three-step tiebreaker. **Preserve the existing status-guard transaction:** today's `tabulateResults` wraps its final write in `runTransaction`, re-reading the session and aborting if `status` is no longer `'voting'` — this guards against a double-click on "close voting" or a concurrent phase change writing two conflicting results. Port it with the client SDK's `runTransaction` (same pattern, works under the existing rules); do not replace it with a plain `updateDoc`.

Note the actual `httpsCallable` call sites in the current code are the session lobby page (confirmBallot), the nominate page (narrowBallot), and the vote page (tabulateResults) — `HostBar.tsx` contains none; after the U2 port these are the SessionLobby, Nominate, and Vote route components listed above. Structure as pure core functions (take plain data, return the update payload) with thin Firestore wrappers, so the cores are unit-testable without emulators — mirror `functions/src/tabulateCore.ts`, whose tests move here. `web/src/lib/ahp.ts` becomes the single AHP copy; `packages/ahp/src/ahp.test.ts` (278 lines) moves next to it unchanged. Replace the `httpsCallable` call sites with direct calls to the orchestration wrappers. Add vitest to `web` and wire `npm test -w web`.

**Execution note:** Move the existing test suites first and keep them green throughout the port — they are the behavior spec for this unit (characterization-style safety net).

**Test scenarios:**
- All existing AHP unit tests pass unchanged against `web/src/lib/ahp.ts`.
- All existing `tabulateCore` tests pass against the ported core.
- Narrowing core: 8 nominations with 2 duplicates and cap 6 → deduped 6 → auto-open (ballot written, status `voting`); 9 unique with cap 6 → `proposedBallot` of 6 + `ballotConfirmPending: true`.
- Tabulation core: two voters with known priority vectors → aggregate ranking matches the worked example in `design/03-ahp-method.md`; single option → score 1.0 + playful note; exact tie → tiebreaker fires and `tieBreakMethod` recorded.
- Emulator integration: creator clicking "Start voting" in the lobby produces the same Firestore session-doc transition the Cloud Function used to produce; a non-creator participant attempting the same write path is denied by rules.

**Verification:** `npm test -w web` green; emulator full loop still completes with functions emulator **stopped** (proves no lingering callable dependency).

---

### U4. Remove functions/packages/e2e; collapse workspaces

- **Goal:** Delete the now-dead workspaces and configuration so the repo structure matches the new architecture.
- **Requirements:** R4, R7.
- **Dependencies:** U3.
- **Files:** delete `functions/`, `packages/`, `e2e/`; edit `package.json` (root), `firebase.json`, `package-lock.json` (regenerate), `.gitignore`

**Approach:** Remove the three workspaces from root `package.json` (`workspaces: ["web"]`), drop root `next`/`firebase-tools`-adjacent pins that existed only for webframeworks (keep `firebase-tools` as the deploy CLI), and rewrite root scripts to proxy `web` (`dev`, `build`, `test`, `lint`, `typecheck`, `emulators`). `firebase.json`: hosting becomes `{"public": "web/dist", "ignore": [...], "rewrites": [{"source": "**", "destination": "/index.html"}]}`; delete the `functions` block and the functions emulator port; keep auth/firestore emulators + UI. Regenerate `package-lock.json`. Delete `firestore-debug.log` and gitignore it.

**Test scenarios:**
- `npm ci && npm run build && npm test && npm run typecheck && npm run lint` all green from a clean checkout.
- `npx firebase-tools emulators:start` boots with only auth/firestore/hosting/UI (no functions).
- `firebase emulators:start` + built `web/dist` served via hosting emulator: deep link `/s/abc123` returns `index.html` (rewrite works).
- Test expectation: none beyond the above — this unit is deletion/config; the smoke suite in U6 is its real proof.

**Verification:** Clean-checkout command battery green; `git grep -l "httpsCallable\|webframeworks" -- web firebase.json package.json` returns nothing (grep is scoped to source: workflows keep `NEXT_PUBLIC_*` secret names by design, and design/plan docs mention the old architecture historically).

---

### U5. Firestore rules review pass

- **Goal:** Confirm the existing rules fully cover the client-orchestration write paths and document the trust model; no redesign.
- **Requirements:** R6.
- **Dependencies:** U3.
- **Files:** `firestore.rules`

**Approach:** Review-and-comment pass: verify creator-only session updates cover `ballot`/`proposedBallot`/`result`/`status` writes from orchestration; verify creator ballot-read access covers tabulation reads; verify nomination reads cover the tiebreaker. Update the stale comments that say "Cloud Functions bypass these rules" to describe the client-orchestration trust model instead. If review finds an actual gap (a write orchestration needs that rules deny), fix it minimally. Field-level update restrictions for creators are explicitly deferred (KTD7).

**Test scenarios:**
- Emulator rules check: creator can write `status`, `ballot`, `proposedBallot`, `result` on their session; a participant (non-creator uid) cannot.
- Participant can still create/update only their own participant doc and own ballot during `voting`.
- Anonymous participant can read the session and roster (needed for join/waiting screens).

**Verification:** The U6 smoke spec passing against emulator rules is the executable proof; manual emulator spot-checks for the deny cases.

---

### U6. Emulator smoke E2E

- **Goal:** One deterministic Playwright spec proves the full decision loop against local emulators.
- **Requirements:** R3, R11.
- **Dependencies:** U4.
- **Files:** `web/e2e/smoke.spec.ts`, `web/playwright.config.ts`, `web/package.json` (script `test:e2e`)

**Approach:** Single spec, chromium only, no retries-as-crutch (keep 1 CI retry max), no cross-test env-var state — the whole loop lives in one test using two browser contexts: context A signs in and creates a session, context B joins anonymously via `/s/{id}`, both nominate, A advances, both vote, A closes voting (client tabulation runs), both see the result screen.

**Creator sign-in mechanism:** context A signs in **anonymously against the Auth emulator** — `firestore.rules` only requires an authenticated uid whose `creatorUid` matches, so anonymous auth exercises the full creator write path without automating Google's `signInWithPopup` account-chooser (which is exactly the flaky-popup brittleness this plan removes; no test backdoor page is reintroduced). The Google sign-in UI path is verified manually in U9.

**Build isolation:** `VITE_*` env vars are baked at build time — setting them when starting `vite preview` has no effect. The `test:e2e` script therefore produces its own emulator-flagged build (`VITE_USE_EMULATORS=true` plus dummy `VITE_FIREBASE_*` values, e.g. project `demo-nomnominate`) and previews that, fully independent of the deployable production build. Run via `firebase emulators:exec --only auth,firestore "playwright test"` with Playwright's `webServer` running the emulator build + preview. Total: one file, well under the size of any app page.

**Test scenarios (the spec itself):**
- Full loop as above completes; result screen shows a winner name and "N voters participated".
- Deep-link join in context B (`/s/{id}` pasted fresh) renders the join page — proves the SPA rewrite path.
- That is deliberately all — edge cases stay in vitest unit tests, not E2E.

**Verification:** `npm run test:e2e -w web` green locally from a clean checkout.

---

### U7. CI rewrite

- **Goal:** Two small workflows that pass: PR = quality gates + emulator smoke; deploy = build → static deploy → HTTP check.
- **Requirements:** R2, R3, R11.
- **Dependencies:** U6.
- **Files:** `.github/workflows/pr.yml`, `.github/workflows/deploy.yml`

**Approach:** `pr.yml` single job: checkout, setup-node 20 + npm cache, `npm ci`, lint, typecheck, `npm test -w web` (vitest), production-config build (with `VITE_FIREBASE_*` mapped from the existing `NEXT_PUBLIC_FIREBASE_*` secrets) to prove the deployable build compiles, install chromium, run the emulator smoke (which performs its own emulator-flagged build per U6; `firebase emulators:exec` needs Java — use the standard `setup-java` step). Drop the preview-channel job (deferred). `deploy.yml`: build → `firebase-tools deploy --only hosting,firestore:rules,firestore:indexes --project nomnominate-prod` with the service-account credential (same pattern as today minus functions and minus the experiments flag) → replace the whole production E2E job with a single **read-only Playwright boot check** against production: load `/`, follow the redirect to `/app`, assert the dashboard shell (h1 + sign-in CTA) renders and the console has no errors. No sign-in, no writes, one spec, chromium only. (A bare `curl` 200 check would pass even when the client crashes on boot — see KTD4.)

**Test scenarios:**
- Open a test PR → single check job green including the smoke spec.
- Merge to main → deploy workflow green end-to-end; the smoke step passes.
- Intentionally broken unit test on a branch → PR job fails at the vitest step (gates actually gate).

**Verification:** One real PR and one real main push, both fully green in the Actions UI — the first fully-green pipeline runs this repo will have had since 2026-06-28.

---

### U8. Design docs update

- **Goal:** Design documents describe the architecture that actually ships.
- **Requirements:** R12.
- **Dependencies:** U4, U5 (the rules-commentary rewrite in `design/02-data-model.md` must reflect U5's finalized trust-model wording).
- **Files:** `design/01-architecture.md`, `design/07-decisions-log.md`, `design/05-auth-and-identity.md` (only if it names Cloud Functions), `design/04-user-flows.md` (executor column/notes only), `design/02-data-model.md` (rules commentary only)

**Approach:** Rewrite `01-architecture.md`: stack table (Vite SPA, static Hosting, Firestore, Auth), new system diagram, "why no server" section carrying KTD1/KTD2 rationale, CI/CD section describing the two workflows. Append decisions-log entries (dated 2026-07-02): drop SSR/webframeworks for static SPA; drop Cloud Functions for client orchestration with the trust-model note; testing pyramid decision. In the other docs, change only sentences that assert Cloud Functions execute transitions/tabulation — the state machine, data model, and AHP method content are unchanged.

**Test scenarios:**
- Test expectation: none — documentation unit. Review check: `grep -ri "cloud functions\|webframeworks\|next.js" design/` returns only historical/decision-log mentions, not current-architecture claims.

**Verification:** Docs read coherently against the shipped repo; decisions log has the three new entries.

---

### U9. Production deploy + verification

- **Goal:** The new architecture is live and the full loop demonstrably works in production.
- **Requirements:** R1, R2.
- **Dependencies:** U7.
- **Files:** none (operational).

**Approach:** Merge the integration branch to `main` (single merge, per the Goal Capsule merge strategy), watch the deploy workflow complete green. Then verify production manually: run the complete decision loop on `https://nomnominate-prod.web.app` with one Google-signed-in creator and one anonymous participant (second device or private window) — create, share-link join, nominate, narrow, vote, result. Specifically confirm the historically-failing spot: the session lobby renders "Share this link" with the QR code (U0's diagnosis note says what to expect here). If the lobby failure reproduces even on the static build, diagnose as a normal client bug within this plan.

**Cloud Functions cleanup (one-time, required for R4):** after the static deploy is verified green and the manual loop completes, delete the lingering production functions — `firebase functions:delete narrowBallot confirmBallot tabulateResults healthCheck --region us-east1 --project nomnominate-prod --force`. Deploying `--only hosting,...` never removes them, and once `functions/` is gone from the repo this explicit command is the only remaining lever. Time the deletion for a moment with no live session (sessions are single-evening, family-scale events): participants on a cached pre-cutover bundle still call the old functions until they refresh, so delete immediately after confirming no session is in flight rather than leaving an unowned, source-less write path into production Firestore running indefinitely.

**Test scenarios:**
- Deploy workflow green including the production boot-check step.
- Manual production loop completes; lobby shows QR + share link; result screen shows winner and voter count.
- Hard refresh mid-session on a production `/s/{id}/vote` URL reloads correctly (rewrite serving `index.html`).
- After cleanup: Firebase console (or `firebase functions:list`) shows zero deployed functions in `nomnominate-prod`.

**Verification:** Green Actions run + completed real production session + zero functions listed in the project. Owner does the family-scale test afterward (tail ownership).

---

## Verification Contract

| Command | Scope | Pass signal |
|---------|-------|-------------|
| `npm run lint -w web` | ESLint | No errors |
| `npm run typecheck -w web` | TypeScript | No errors |
| `npm test -w web` | AHP + orchestration unit tests (vitest) | All pass |
| `npm run build -w web` | Vite production build | `web/dist` produced |
| `npm run test:e2e -w web` | Emulator smoke (Playwright, chromium) | 1 spec green |
| `git grep -l "httpsCallable\|webframeworks" -- web firebase.json package.json` | Dead-architecture audit (source) | No matches |
| `git grep -l "NEXT_PUBLIC" -- web firebase.json package.json` | Dead env-var audit (workflows intentionally keep `NEXT_PUBLIC_*` secret names per KTD6; design/docs may mention them historically) | No matches |
| PR workflow on a test PR | CI | Single job green |
| Deploy workflow on main | CD | Green incl. production boot check |
| `firebase functions:list --project nomnominate-prod` | Post-U9 cleanup | Zero functions |
| Manual: production full loop | Prod verification | create → join → nominate → vote → result completes |

---

## Definition of Done

**Global:**
- Clean checkout: `npm ci && npm run lint && npm run typecheck && npm test && npm run build` all green at root.
- Emulator smoke spec green locally and in PR CI.
- Deploy workflow green end-to-end on `main` (first time since 2026-06-28).
- Production full decision loop completed by a real creator + participant pair.
- `functions/`, `packages/`, `e2e/` directories no longer exist; exactly one `ahp.ts` in the repo.
- The previously deployed Cloud Functions are deleted from the `nomnominate-prod` project (`functions:list` shows zero).
- Design docs updated (three new decisions-log entries; architecture doc matches reality).

**Per-unit done signals:**

| U-ID | Done when |
|------|-----------|
| U1 | Vite build + typecheck green; dev server boots against emulators |
| U2 | Manual emulator full loop works in the SPA; deep links and hard refresh work |
| U3 | All ported unit tests green; emulator loop completes with functions emulator stopped |
| U4 | Clean-checkout battery green; dead-architecture greps return nothing |
| U5 | Rules deny/allow spot-checks pass; comments describe client trust model |
| U6 | Smoke spec green via `emulators:exec` from clean checkout |
| U7 | Real PR and real main push both fully green |
| U8 | Architecture doc + decisions log reflect shipped system |
| U9 | Production loop verified; lobby share-link renders; `functions:list` shows zero deployed functions |

(U0's done signal is its recorded diagnosis note — see the unit.)

---

## Status Addendum (2026-07-04)

**Shipped.** PR mikesnowbie/NomNominate#2 merged to `main` 2026-07-04. U0–U8 complete; CI fully
green (first green pipeline since 2026-06-28). U9 partially complete:

- [x] Merge + deploy workflow green (static deploy + production boot check)
- [x] Manual production verification by owner — full decision loop completed on
      nomnominate-prod.web.app; **production worked correctly for the first time**,
      including the historically-failing lobby "Share this link" screen.
- [x] **Cloud Functions cleanup (done 2026-12-26, see the update below)** — required for R4. Run when no
      session is live:
      `firebase functions:delete narrowBallot confirmBallot tabulateResults healthCheck --region us-east1 --project nomnominate-prod --force`
      then confirm `firebase functions:list --project nomnominate-prod` shows zero.
- [x] **Review decision gates (settled 2026-12-26, see the update below)** (from the PR #2 review, owner
      judgment; all safe to defer or decline for a family app):
      1. Tighten nominations create rule: `request.resource.data.submittedBy == [request.auth.uid]`
         (+ participant-existence check) — blocks nomination-count inflation.
      2. Split sessions `get`/`list` rules; scope `list` to `creatorUid == request.auth.uid`
         — stops anonymous enumeration of all sessions (Dashboard query still works).
      3. Decide whether `onSnapshot` listeners get error callbacks (a "connection lost"
         banner) — today a stream error leaves the UI silently stale (parity with old app).

## Update (2026-12-26)

- All the old Cloud Functions are deleted. There were five: the four listed above, and the
  server for the old Next.js version.
- Items 1 and 2 of the review decision gates are done, in pull request 12.
- Item 3, the "connection lost" message, is now issue 35.
