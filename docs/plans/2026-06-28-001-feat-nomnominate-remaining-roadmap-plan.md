---
title: NomNominate Remaining Roadmap
type: feat
date: 2026-06-28
artifact_contract: ce-unified-plan/v1
artifact_readiness: implementation-ready
product_contract_source: ce-plan-bootstrap
execution: code
---

# NomNominate Remaining Roadmap

> **Update (2026-12-28):** this plan is a record of the original roadmap. Open work is now
> tracked in [GitHub Issues](https://github.com/mikesnowbie/NomNominate/issues). The paths
> below are from the old Next.js version.

## Goal Capsule

- **Objective:** Complete NomNominate from a functional prototype to a polished, shareable app for the family — covering the Phase 1 branding pass, Phase 2 restaurant logo enrichment, and Phase 3 edge-case hardening and delight moments.
- **Authority:** Mike Snow (owner). Implementer follows this plan and surfaces genuine blockers; exercises judgment on details the plan leaves open.
- **Stop conditions:** Any change that requires creating additional Firebase projects, introduces billing beyond Clearbit's free tier, or alters the AHP math spec in `design/03-ahp-method.md` requires owner confirmation before proceeding.
- **Execution profile:** Multi-unit, multi-phase. Work units sequentially within each phase group; CI must be green before advancing to the next phase group.
- **Tail ownership:** Mike Snow reviews branding and confirms Clearbit logo quality before Phase 2 is marked done.

---

## Product Contract

### Summary

NomNominate's core decision loop (create → join → nominate → narrow → vote → AHP tabulate → result) is complete and deployed to production. This plan covers everything that remains: CI infrastructure to complete the Phase 0 pipeline, a Tailwind-based branding pass to give the app its "deliberately overkill" personality, Phase 2 restaurant logo enrichment via Clearbit's free logo CDN, and Phase 3 edge-case hardening and delight moments.

### Requirements

**CI / Infrastructure**

- R1. Every PR triggers a Firebase Hosting preview channel deploy, producing an ephemeral review URL.
- R2. The PR preview channel is cleaned up automatically after the PR closes (via TTL or action cleanup).

**Design System / Branding**

- R3. The `web` workspace uses Tailwind CSS v3 with PostCSS for all styling.
- R4. Brand colors, typography, and spacing are declared as Tailwind design tokens under `theme.extend` and referenced consistently across all pages.
- R5. The brand tone is playful and self-aware; visual affordances lean into the absurdity of applying AHP to restaurant choices.
- R6. All inline `style={{ }}` props are replaced with Tailwind utility classes across every page and component.

**Participant UI**

- R7. The join page communicates the NomNominate brand on first impression.
- R8. The nomination page's seed chips and free-text boxes are visually clear and thumb-friendly on mobile (375 px viewport).
- R9. The vote page's pairwise slider cards are legible and clearly labelled; progress dots indicate how many comparisons remain.
- R10. The result screen celebrates the winner with branded styling; voterCount is displayed below the ranked list.
- R11. The creator is prompted on the session lobby results view to save a new winner to their standard options.

**Creator UI**

- R12. The creator dashboard, session lobby, and standard options pages are styled consistently with the participant flow.
- R13. The session lobby's ballot-confirm panel is clearly labelled and usable on mobile.

**Phase 2 — Restaurant enrichment**

- R14. When a winner or ballot option has a resolvable name, its logo is fetched from Clearbit's logo CDN and displayed in the winner box and ballot display.
- R15. Logo fetch degrades gracefully: if the logo fails to load (e.g., free-text "Grandma's Kitchen"), the emoji or a default `🍽️` placeholder is shown instead.
- R16. No API key or paid tier is required; the Clearbit logo CDN URL pattern (`https://logo.clearbit.com/{domain}`) is sufficient.

**Phase 3 — Edge cases and delight**

- R17. A participant who joins while the session is already in voting status is redirected to the vote page, not the nominate page.
- R18. A session with one ballot option short-circuits `tabulateResults` to a result with a playful note ("Only one option — easy choice!").
- R19. When a tie-break coin flip decides the winner, the result screen displays a fun coin-flip indicator.
- R20. A participant's `lastSeen` timestamp is updated via a periodic heartbeat; the roster marks a participant "away?" if their last heartbeat was >5 minutes ago.

### Scope Boundaries

**Deferred to follow-up work**

- Push / web-push notification nudges (real delivery, not just local animation)
- "Time's up" notice when the creator force-advances phase (requires distinguishing auto-advance from force-advance in session state)
- Retention / cleanup policy for old sessions and anonymous accounts
- Abuse or rate limits on session creation and nominations
- Anonymous → Google account upgrade flow

**Outside this product's identity**

- Native app wrapper (Flutter / Capacitor)
- Weighted AHP criteria (multi-level hierarchy with price, distance, cuisine sliders)
- Distance / maps integration
- History and stats across sessions

---

## Planning Contract

### Key Technical Decisions

KTD1. **Tailwind CSS v3 with PostCSS.** Tailwind v4 uses a different config format (`@tailwindcss/postcss`) and its Next.js 15 App Router integration has active churn at the time of planning. Tailwind v3 via `tailwind.config.ts` + `postcss.config.js` is the stable path for the SSR/webframeworks deployment. Design tokens live under `theme.extend.colors` in `tailwind.config.ts`.

KTD2. **Clearbit logo CDN — domain heuristic, no API key.** Clearbit's logo CDN (`https://logo.clearbit.com/{domain}`) is free with no authentication. Domain guessing is best-effort and client-side: strip non-alphanumeric characters, lowercase, remove spaces, append `.com`. This hits well-known chains reliably and silently misses free-text names. The `<img onError>` handler shows the fallback emoji. No server round-trip.

KTD3. **Coin flip persistence in `tabulateResults`.** When a tie-break coin flip is used, the function writes `tieBreakMethod: 'coinFlip'` alongside `result`, `voterCount`, and `status` in the session doc update. The client reads this field and conditionally shows a coin-flip animation. No new cloud function is needed.

KTD4. **Presence heartbeat is client-side only.** The `lastSeen` field already exists in `participants/{pid}`. A `setInterval` in participant-facing pages (nominate, vote) calls `updateDoc({ lastSeen: serverTimestamp() })` every 60 seconds. The existing `onSnapshot` delivers updated values in real-time; the roster computes `isAway = (now - lastSeen.toMillis()) > 300_000` locally.

KTD5. **voterCount in session doc.** The current `tabulateResults` function does not write `voterCount`. This is a missing implementation of the data model's `result.voterCount` field. The fix is a one-liner: add `voterCount: voterResults.length` to the session doc update in `tabulateResults.ts`. The result screen and session lobby read this value.

KTD6. **Save-winner prompt lives on the creator session lobby, not the public result page.** Reading `users/{creatorUid}` from the public result page would require an anonymous user to read a record owned by someone else's UID — a Firestore rules violation. The session lobby (`/app/session/[id]`) is Google-authenticated and always has the correct auth context.

KTD7. **AHP module copies are kept as-is.** Three copies of the AHP module exist (`packages/ahp/src/ahp.ts`, `web/lib/ahp.ts`, `functions/src/ahp.ts`). This duplication is intentional for the SSR / Functions boundary. No consolidation is planned in this roadmap.

KTD8. **Firebase Hosting preview channels via `FirebaseExtended/action-hosting-deploy@v0`.** This action creates a preview channel named `pr-${{ github.event.number }}`, posts the URL as a PR comment, and uses the existing `FIREBASE_SERVICE_ACCOUNT_PROD` secret and `FIREBASE_APP_ID` env. Set `expires: 7d`. The preview job depends on the `check` job and runs the same web build step the deploy workflow uses.

### High-Level Technical Design

**Implementation phasing and dependencies:**

```mermaid
flowchart TB
  U1[U1: CI preview channel]
  U2[U2: Tailwind setup]
  U3[U3: Design tokens + brand shell]
  U4[U4: Brand join + nominate]
  U5[U5: Brand vote]
  U6[U6: Brand result + voterCount]
  U7[U7: Brand creator pages + save-winner]
  U8[U8: Clearbit logos]
  U9[U9: Edge cases]
  U10[U10: Coin flip display]
  U11[U11: Presence heartbeat]

  U1 --- U8
  U2 --> U3
  U3 --> U4
  U3 --> U5
  U3 --> U6
  U3 --> U7
  U4 --> U8
  U5 --> U8
  U6 --> U8
  U7 --> U8
  U6 --> U10
  U4 --> U11
  U5 --> U11
```

U1 and U2 can start in parallel immediately. U3 unblocks all branding units (U4–U7), which can run in parallel once U3 is done. U8 (logos) depends on all four branding units. U9, U10, and U11 are independent of each other and can be worked after the branding units they depend on are complete.

**Design token hierarchy:** `tailwind.config.ts` establishes a flat token set: `brand.orange` (`#f97316`, primary CTA), `brand.warm` (`#fff7ed`, winner box background), `brand.muted` (`#6b7280`, secondary text), `brand.border` (`#e5e7eb`, default border). Typography: system `font-sans` with `font-bold tracking-wide` for headers. Default interactive element radius: `rounded-lg`. These tokens replace the scattered hardcoded hex values in current inline styles.

### Assumptions

- The Firebase project name is `nomnominate-prod` (matching the existing deploy workflow).
- `FIREBASE_SERVICE_ACCOUNT_PROD` and `FIREBASE_APP_ID` secrets are already configured in the repo's GitHub Actions secrets.
- The `web` workspace installs via `npm` (not `bun`).
- Tailwind v3 detects `postcss.config.js` via Next.js's built-in PostCSS pipeline — no `next.config.ts` changes needed.
- `functions/src/narrowBallot.ts` and `functions/src/tabulateResults.ts` already read from the nominations subcollection; the coin-flip tiebreaker in U10 can build on that existing read.

---

## Implementation Units

### Unit Index

| U-ID | Title | Key files | Depends on |
|------|-------|-----------|------------|
| U1 | PR preview channel CI | `.github/workflows/pr.yml` | — |
| U2 | Tailwind CSS setup | `web/package.json`, `web/tailwind.config.ts`, `web/postcss.config.js` | — |
| U3 | Design tokens + brand shell | `web/tailwind.config.ts`, `web/app/globals.css`, `web/app/layout.tsx` | U2 |
| U4 | Brand participant join + nominate | `web/app/s/[sessionId]/page.tsx`, `web/app/s/[sessionId]/nominate/page.tsx` | U3 |
| U5 | Brand vote page | `web/app/s/[sessionId]/vote/page.tsx` | U3 |
| U6 | Brand result screen + voterCount | `web/app/s/[sessionId]/result/page.tsx`, `functions/src/tabulateResults.ts` | U3 |
| U7 | Brand creator pages + save-winner | `web/app/app/page.tsx`, `web/app/app/session/[id]/page.tsx`, `web/app/app/standard-options/page.tsx`, `web/components/HostBar.tsx` | U3 |
| U8 | Clearbit logo integration | `web/components/RestaurantLogo.tsx`, `web/app/s/[sessionId]/vote/page.tsx`, `web/app/s/[sessionId]/result/page.tsx` | U4, U5, U6, U7 |
| U9 | Edge cases: late joiner + single-option | `web/app/s/[sessionId]/page.tsx`, `functions/src/tabulateResults.ts` | — |
| U10 | Coin flip display | `functions/src/tabulateResults.ts`, `web/app/s/[sessionId]/result/page.tsx` | U6 |
| U11 | Presence heartbeat + away indicator | `web/app/s/[sessionId]/nominate/page.tsx`, `web/app/s/[sessionId]/vote/page.tsx` | U4, U5 |

---

### U1. PR preview channel CI

- **Goal:** Every PR triggers a Firebase Hosting preview channel deploy and posts the URL as a PR comment.
- **Requirements:** R1, R2.
- **Dependencies:** None.
- **Files:** `.github/workflows/pr.yml`

**Approach:** Add a `preview` job to the existing PR workflow with `needs: check`. Use `FirebaseExtended/action-hosting-deploy@v0` with `repoToken: ${{ secrets.GITHUB_TOKEN }}`, `firebaseServiceAccount: ${{ secrets.FIREBASE_SERVICE_ACCOUNT_PROD }}`, `projectId: nomnominate-prod`, `channelId: pr-${{ github.event.number }}`, and `expires: 7d`. The job needs a web build step first — mirror the build step from `.github/workflows/deploy.yml` (including the Firebase env secrets). The action automatically posts the preview URL as a PR comment and handles channel expiry.

**Patterns to follow:** `.github/workflows/deploy.yml` build step, secret names, `FIREBASE_CLI_EXPERIMENTS: webframeworks` env var.

**Test scenarios:**
- Open a test PR → `preview` job runs, PR comment appears with a `nomnominate-prod--pr-<N>-<hash>.web.app` URL within ~5 minutes.
- `check` job fails → `preview` job is skipped via `needs: check` dependency.
- PR closes → preview channel expires after 7 days (TTL enforced by Firebase).

**Verification:** Preview URL in PR comment. Channel visible in Firebase Hosting Console under "Preview channels."

---

### U2. Tailwind CSS setup

- **Goal:** Add Tailwind CSS v3 to the `web` workspace with PostCSS; confirm the build still passes before any styling changes.
- **Requirements:** R3.
- **Dependencies:** None (can run in parallel with U1).
- **Files:** `web/package.json`, `web/tailwind.config.ts`, `web/postcss.config.js`

**Approach:** Add `tailwindcss`, `postcss`, and `autoprefixer` as devDependencies in `web/package.json`. Create `web/tailwind.config.ts` with `content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}']`. Create `web/postcss.config.js` with the standard `tailwindcss` and `autoprefixer` plugins. Next.js 15 App Router detects `postcss.config.js` automatically — no `next.config.ts` changes needed.

Do not add `@tailwind` directives to `globals.css` yet; that is U3.

**Test scenarios:**
- `npm run build -w web` succeeds after adding config files.
- `npm run typecheck -w web` passes (TypeScript sees `tailwind.config.ts` correctly).
- No existing page styles change (no Tailwind directives active yet).

**Verification:** `npm run build -w web` and `npm run typecheck -w web` both green.

---

### U3. Design tokens + brand shell

- **Goal:** Define the NomNominate brand token set in the Tailwind config; activate Tailwind in `globals.css`; apply base brand classes to the root layout.
- **Requirements:** R4, R5.
- **Dependencies:** U2.
- **Files:** `web/tailwind.config.ts`, `web/app/globals.css`, `web/app/layout.tsx`

**Approach:** Extend `tailwind.config.ts` with:
```typescript
colors: {
  brand: {
    orange: '#f97316',
    warm:   '#fff7ed',
    muted:  '#6b7280',
    border: '#e5e7eb',
  },
},
```
These values match the hex colors already scattered across current inline styles — the tokens do not change the palette, they name it.

In `web/app/globals.css`, add `@tailwind base`, `@tailwind components`, and `@tailwind utilities` at the top. Remove any conflicting global resets that Tailwind base now handles (margin, box-sizing). Keep the existing CSS variables if any are used by current code.

In `web/app/layout.tsx`, update the `<body>` className to `"font-sans antialiased bg-white text-gray-900"`.

**Test scenarios:**
- `npm run build -w web` passes.
- DevTools show `--tw-*` variables on the root.
- The root route (`/`) and `/app` render without white-on-white or layout-collapse regression.
- No page loses basic readability (existing inline styles still apply over Tailwind base).

**Verification:** Visual spot-check of `/app` and `/s/{id}` pages in dev mode against emulator.

---

### U4. Brand participant join + nominate pages

- **Goal:** Replace all inline styles on the join page and nominate page with Tailwind utility classes.
- **Requirements:** R6, R7, R8.
- **Dependencies:** U3.
- **Files:** `web/app/s/[sessionId]/page.tsx`, `web/app/s/[sessionId]/nominate/page.tsx`

**Approach:** Convert every `style={{ }}` prop to Tailwind classes. This is a styling-only pass — all existing logic, handlers, and Firestore calls are unchanged.

Key affordance improvements:
- Join page: wrapper `max-w-sm mx-auto px-6 py-10`; nickname input `w-full border border-brand-border rounded-lg px-3 py-2`; "Join" button `w-full bg-brand-orange text-white font-bold py-3 rounded-xl disabled:opacity-40`.
- Nominate page: seed chips use `flex flex-wrap gap-2`; selected chip gets `ring-2 ring-brand-orange bg-orange-50`; free-text inputs have clear `#1`, `#2`, `#3` labels; submit button is `w-full` at bottom.
- Waiting screen: roster shows submitted names with a `✓` indicator and pending names with the nudge button; progress indicator uses `bg-brand-orange` width percentage.

If `HostBar.tsx` contains inline styles, convert them here since both pages use it.

**Test scenarios:**
- Join page renders brand-orange submit button; nickname field enables button on input.
- Nickname collision shows error text.
- Seed chip toggles highlighted/unhighlighted state; visual distinction is clear.
- Waiting screen shows correct progress at 0%, 50%, 100% participant submission.
- Nudge button shows "Poke sent!" after clicking (local state, no regression).
- 375 px viewport: all elements fit without horizontal overflow.

**Verification:** Local dev against emulator. `npm run typecheck -w web` passes. No `style={{}}` in these files (grep confirms).

---

### U5. Brand vote page

- **Goal:** Replace all inline styles on the vote page with Tailwind utilities; improve slider card legibility.
- **Requirements:** R6, R9.
- **Dependencies:** U3.
- **Files:** `web/app/s/[sessionId]/vote/page.tsx`

**Approach:** Convert every `style={{ }}` to Tailwind classes.

Key affordance improvements:
- Progress dots: `w-3 h-3 rounded-full bg-brand-orange` (answered) vs `bg-gray-200` (pending).
- Pair cards: `rounded-xl border border-brand-border p-5 bg-gray-50 shadow-sm`; option names `font-bold text-lg text-center`.
- Side labels: `text-sm text-gray-500`; whichever side the slider is pulled toward renders `font-bold text-brand-orange`.
- Range slider: native `<input type="range">` with `accent-orange-500 w-full`.
- CR feedback: the existing `crLabel` helper returns a color string — map it to a Tailwind class via a small lookup (`green` → `text-green-600`, `yellow` → `text-yellow-600`, `red` → `text-red-600`) rather than an arbitrary inline color value.
- Waiting screen follows U4's roster pattern.

**Test scenarios:**
- 3 ballot options → 3 pair cards render; progress dots start gray, turn orange as each slider is moved from center.
- Submit button disabled until all pairs have non-zero values.
- CR feedback changes color as sliders are adjusted for varying consistency profiles.
- 375 px viewport: pair cards render without horizontal scroll.
- "Your vote is in!" waiting screen shows correct `votedCount / totalParticipants`.

**Verification:** Local emulator test with ≥2 ballot options. `npm run typecheck -w web` passes. No `style={{}}` in this file.

---

### U6. Brand result screen + voterCount

- **Goal:** Restyle the result screen with Tailwind; fix the missing `voterCount` field in the cloud function and display it on the result screen.
- **Requirements:** R6, R10.
- **Dependencies:** U3.
- **Files:** `web/app/s/[sessionId]/result/page.tsx`, `functions/src/tabulateResults.ts`

**Approach:**

**voterCount fix (functions/src/tabulateResults.ts):** Add `voterCount: voterResults.length` to the `sessionRef.update(...)` call. This completes the data model spec. Also add `SessionData.voterCount` to the interface in the result page.

**Styling (web/app/s/[sessionId]/result/page.tsx):** Convert inline styles to Tailwind.
- Winner box: `bg-brand-warm border-2 border-brand-orange rounded-2xl p-6 text-center mb-8`.
- Winner emoji: `text-6xl`.
- Winner name: `text-3xl font-bold text-orange-700`.
- Score: `text-sm text-orange-900 mt-1`.
- Ranked list rows: `rounded-xl border border-brand-border p-3 flex items-center gap-3 mb-2`.
- Score bar: `bg-brand-orange h-2 rounded-full` with percentage width.
- Confetti canvas: no change to animation logic; ensure the canvas is absolutely positioned over the winner box.
- voterCount: below the ranked list, `text-sm text-brand-muted text-center mt-4` — `"X voters participated"`.

Note: U10 (coin flip display) adds a UI element above the winner box; leave space for it.

**Test scenarios:**
- Result screen shows winner box with emoji, name, score.
- Ranked list renders for all options with score bars.
- `voterCount` displayed correctly ("3 voters participated") after `tabulateResults` is called.
- Confetti animation fires on page load (no regression).
- 375 px viewport: winner box doesn't overflow.

**Verification:** `npm run typecheck -w web` and `npm run typecheck -w functions` pass. `voterCount` field present in Firestore session doc after tabulation. No `style={{}}` in this file.

---

### U7. Brand creator pages + save-winner prompt

- **Goal:** Restyle all creator-facing pages with Tailwind; add a save-winner prompt to the session lobby's results state.
- **Requirements:** R6, R11, R12, R13.
- **Dependencies:** U3.
- **Files:** `web/app/app/page.tsx`, `web/app/app/session/[id]/page.tsx`, `web/app/app/standard-options/page.tsx`, `web/components/HostBar.tsx`

**Approach:**

Convert all inline styles to Tailwind across all four files.

**Save-winner prompt (`web/app/app/session/[id]/page.tsx`, results state):** When `session.status === 'results'` and `session.result` exists:
1. Read the creator's `users/{uid}.standardOptions` (the creator is Google-authenticated here, so the Firestore rules allow it).
2. Check if `session.result[0].name` already exists in `standardOptions` (case-insensitive).
3. If not: render a card — `🌟 [winner.emoji] [winner.name] won! Save it to your restaurant list?` with "Yes, save it" and "Skip" buttons.
4. "Yes, save it" calls `updateDoc(userRef, { standardOptions: arrayUnion({ id: crypto.randomUUID(), name: winner.name, emoji: winner.emoji, addedAt: serverTimestamp() }) })` then dismisses the card.
5. "Skip" sets local state to dismiss.

The card renders above the "View full results" link. Use `useState<boolean>` to control dismissed state.

**Test scenarios:**
- Dashboard: signed-out state shows Google sign-in; signed-in shows active sessions list and "Start a NomNomination" CTA.
- Session lobby: QR code renders; roster updates on participant join; ballot-confirm panel is labelled and works on mobile.
- Session lobby results state: "🌟 Tacos won! Save it to your restaurant list?" card appears; "Yes" adds to standardOptions (visible in standard options page); "Skip" dismisses.
- Save prompt does NOT appear if winner name is already in standardOptions.
- Standard options page: add form works; remove button removes.
- HostBar renders correctly in all phase states across participant and creator pages.

**Verification:** Full creator flow in emulator. `npm run typecheck -w web` passes. No `style={{}}` in these files.

---

### U8. Clearbit logo integration

- **Goal:** Fetch restaurant logos from Clearbit's logo CDN for winner and ballot option display; show emoji or `🍽️` placeholder on failure.
- **Requirements:** R14, R15, R16.
- **Dependencies:** U4, U5, U6, U7.
- **Files:** `web/components/RestaurantLogo.tsx` (create), `web/app/s/[sessionId]/vote/page.tsx`, `web/app/s/[sessionId]/result/page.tsx`

**Approach:**

Create `web/components/RestaurantLogo.tsx`:
```typescript
// Best-effort domain derivation; silently falls back to emoji on any error
function nameToGuessedDomain(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '') + '.com';
}
```
The component takes `name: string`, `emoji?: string`, and `size?: 'sm' | 'lg'` props. It renders `<img src={`https://logo.clearbit.com/${domain}`} onError={() => setFailed(true)} />` sized `w-8 h-8` (sm) or `w-12 h-12` (lg) with `rounded object-contain`. On `failed`, renders `{emoji ?? '🍽️'}` as the fallback.

Use this component:
- In the result screen winner box (size `lg`), and ranked list rows (size `sm`).
- In the vote page pair card headers (size `sm`, one logo per option).

Browser-level HTTP caching means each domain is fetched at most once per session. No memoisation needed in code.

**Test scenarios:**
- "McDonald's" → domain guess `mcdonalds.com` → logo renders.
- "Grandma's Kitchen" → domain guess `grandmaskitchen.com` → 404 → emoji `🍳` (or whatever emoji was set) renders.
- No name provided (edge case): `🍽️` renders immediately.
- No network request is made for every slider interaction (logos only appear in pair card headers, not per pair).

**Verification:** Local dev with a test session containing "McDonald's" and a free-text option. Logo/fallback renders correctly for each. `npm run typecheck -w web` passes.

---

### U9. Edge cases: late joiner + single-option short-circuit

- **Goal:** Redirect late joiners to the correct phase; short-circuit single-option tabulation with a playful result.
- **Requirements:** R17, R18.
- **Dependencies:** None.
- **Files:** `web/app/s/[sessionId]/page.tsx`, `functions/src/tabulateResults.ts`

**Approach:**

**Late joiner guard (`web/app/s/[sessionId]/page.tsx`):** After reading the session doc (before writing the participant doc), check `session.status`:
- `'nominating'` → existing behaviour (write participant doc, redirect to `/s/{id}/nominate`).
- `'voting'` → write participant doc (they can still vote), redirect to `/s/{id}/vote`.
- `'results'` → redirect to `/s/{id}/result` without writing a participant doc.
- `'closed'` → render an inline "This session is closed" message; do not write a participant doc.

**Single-option short-circuit (`functions/src/tabulateResults.ts`):** After narrowing to the ballot array, if `ballot.length === 1`, skip AHP entirely and write the single option as the winner with `score: 1.0` and `notes: "Only one option — easy choice!"`. If `ballot.length === 0`, write a sensible error note and set `status: 'closed'` (degenerate case; creator curated an empty ballot — should not happen in practice but guard it).

Note: this file is also touched by U6 (voterCount) and U10 (coin flip). Sequence as U6 → U9 → U10 to avoid merge conflicts.

**Test scenarios:**
- Creator force-advances to voting before a participant joins → join page detects `status: 'voting'` → participant doc created → redirected to vote page → can submit a ballot.
- Session is in `results` → join page redirects to result page without creating a participant.
- Session is `closed` → join page shows "This session is closed" without any Firestore write.
- `tabulateResults` called with one ballot option → result has 1 item, score 1.0, `notes: "Only one option — easy choice!"`.

**Verification:** Manual emulator test of each scenario. `npm run typecheck -w functions` passes.

---

### U10. Coin flip display

- **Goal:** Persist the tie-break method in the result doc; show a coin-flip indicator on the result screen when it was used.
- **Requirements:** R19.
- **Dependencies:** U6 (result screen styled before adding coin-flip UI).
- **Files:** `functions/src/tabulateResults.ts`, `web/app/s/[sessionId]/result/page.tsx`

**Approach:**

**Server (`functions/src/tabulateResults.ts`):** After sorting results by score descending, detect a tie: `Math.abs(sorted[0].score - sorted[1].score) < 1e-6`. If tied, apply the three-step tiebreaker from `design/03-ahp-method.md` (nominationCount → earliest nomination timestamp → coin flip via `Math.random() < 0.5`). Write `tieBreakMethod: 'coinFlip' | 'nominationCount' | 'nominationTime'` to the session update. Reading nominations for the tiebreaker is already done by `narrowBallot`; `tabulateResults` may need to read them too, or receive them as part of the ballot structure.

**Client (`web/app/s/[sessionId]/result/page.tsx`):** Add `tieBreakMethod?: string` to `SessionData`. When `session.tieBreakMethod === 'coinFlip'`, render above the winner box: `🪙 This was too close to call — a coin flip decided it!` in `text-sm italic text-brand-muted text-center mb-4` with a `animate-spin` coin emoji (use CSS `animation: spin 0.6s ease-out 1` for a one-shot spin on mount, implemented via a short `useEffect` that adds a class).

Note: sequence this unit after U9 since both touch `tabulateResults.ts`.

**Test scenarios:**
- Two options with identical AHP scores (crafted ballot): `tieBreakMethod` written to Firestore; coin-flip animation visible on result page.
- Two options where one has more nominations: `tieBreakMethod: 'nominationCount'`; no coin-flip indicator shown.
- Normal result with a clear winner: `tieBreakMethod` undefined or absent; no indicator.

**Verification:** Manual emulator test with a two-option equal-preference ballot. `tieBreakMethod: 'coinFlip'` in Firestore session doc. Coin-flip text and animation visible on result page. `npm run typecheck -w functions` and `npm run typecheck -w web` pass.

---

### U11. Presence heartbeat + away indicator

- **Goal:** Periodic `lastSeen` writes keep participant presence fresh; the nominate and vote waiting screens show "away?" for participants idle >5 minutes.
- **Requirements:** R20.
- **Dependencies:** U4 (nominate page), U5 (vote page).
- **Files:** `web/app/s/[sessionId]/nominate/page.tsx`, `web/app/s/[sessionId]/vote/page.tsx`

**Approach:**

In both pages, add a `useEffect` that starts a `setInterval` at 60 000 ms. Each tick calls:
```typescript
updateDoc(
  doc(db, 'sessions', sessionId, 'participants', storedSession.participantId),
  { lastSeen: serverTimestamp() }
)
```
Wrap the call in a try/catch to swallow errors silently (a heartbeat write failure must never break the page). Clear the interval on component unmount via the effect's cleanup function.

In the participant roster rendered in the waiting screens of both pages, a `Participant` object has a `lastSeen` field (Firestore Timestamp). Compute:
```typescript
const isAway = participant.lastSeen
  ? (Date.now() - participant.lastSeen.toMillis()) > 300_000
  : false;
```
Render the participant name with `text-brand-muted italic` and a `(away?)` suffix when `isAway` is true. The existing `onSnapshot` listener delivers real-time `lastSeen` updates, so the indicator updates live.

**Test scenarios:**
- Nominate page open: Firestore console shows `lastSeen` updating every ~60 seconds for the current participant.
- Tab left idle for >5 minutes: other participants' rosters show `(away?)` next to that participant after the next snapshot update.
- Tab closed: `lastSeen` stops updating; after 5 minutes the `(away?)` indicator appears for others.
- Heartbeat `updateDoc` fails (emulator offline mode): no console error breaks the page.

**Verification:** Local emulator with two participants. Confirm `lastSeen` field updates in Firestore console. `npm run typecheck -w web` passes.

---

## Verification Contract

| Command | Scope | Pass signal |
|---------|-------|-------------|
| `npm test -w packages/ahp` | AHP unit tests | All tests pass |
| `npm run typecheck -w packages/ahp` | AHP TypeScript | No errors |
| `npm run typecheck -w web` | Web TypeScript | No errors |
| `npm run typecheck -w functions` | Functions TypeScript | No errors |
| `npm run lint -w web` | ESLint | No errors or warnings |
| `npm run build -w web` | Next.js production build | Build succeeds |
| `grep -r 'style={{' web/app web/components` | Inline style audit | No matches |
| Manual: emulator full loop | Integration | create → join → nominate → vote → result completes end-to-end |
| Manual: PR preview channel | CI | PR comment appears with preview URL within 5 minutes of PR open |

---

## Definition of Done

**Global:**
- All TypeScript typechecks pass across `web`, `functions`, and `packages/ahp`.
- Lint is clean.
- AHP unit tests pass.
- Next.js production build is clean.
- `grep -r 'style={{' web/app web/components` returns no matches.
- CI PR workflow produces a preview channel comment on a test PR.
- Manual emulator run of the full session lifecycle completes without errors.

**Per-unit done signals:**

| U-ID | Done when |
|------|-----------|
| U1 | PR comment with preview URL appears on a test PR; `check` failure skips preview job |
| U2 | `tailwind.config.ts` and `postcss.config.js` exist; `npm run build -w web` green; no visible style changes |
| U3 | Brand tokens visible in DevTools; `body` uses `font-sans`; pages render without regression |
| U4 | Join + nominate pages have no `style={{}}` props; 375 px viewport renders without overflow |
| U5 | Vote page has no `style={{}}` props; all pair cards render; progress dots update on slider move |
| U6 | `tabulateResults` writes `voterCount`; result screen displays `"X voters participated"` |
| U7 | All creator pages have no `style={{}}` props; save-winner card appears on session lobby results state and correctly adds to standardOptions |
| U8 | "McDonald's" shows logo; free-text name shows emoji fallback; no console errors on load |
| U9 | Late joiner during voting is redirected to vote page; single-option result has `notes: "Only one option — easy choice!"` |
| U10 | Tie scenario: `tieBreakMethod: 'coinFlip'` in Firestore; coin-flip animation visible on result page |
| U11 | `lastSeen` updates every ~60s in Firestore console; `(away?)` appears after 5 minutes of inactivity |
