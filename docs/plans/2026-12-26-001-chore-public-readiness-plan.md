---
title: Publish NomNominate as an Honest Work in Progress
type: chore
date: 2026-12-26
artifact_contract: ce-unified-plan/v1
artifact_readiness: approved
execution: code
---

# Publish NomNominate as an Honest Work in Progress

## Goal

Make the repo public with clean history, safe workflows, a README that tells the truth
about what works and what does not, and a backlog in GitHub Issues.

**Owner approval is required before:** any force push, opening or merging a PR, creating
issues, changing visibility, or changing repo settings.

## What the audit found

Baseline on `main` before any changes, in a fresh clone: 62 unit tests, lint, typecheck, build, and the
emulator smoke test all pass. The live site responds.

| Area | Finding | Action |
|---|---|---|
| Secrets | gitleaks is clean across the full history. No Firebase keys, local user paths, or personal emails in any diff. | None |
| Commit identity | 38 of 42 commits use a local machine hostname as the author email. The rest are noreply. | U1 |
| Family details | No family names in tracked files, commit messages, or PR text. | None |
| `.firebaserc` and web config | Holds only the project ID, which is public by design. | None |
| Firestore rules | Any anonymous user can list every session, then read its nicknames and nominations. A participant can also forge `submittedBy`. | U3, before going public |
| Cloud Functions | Four retired functions were queued for deletion in July. The audit found five. All are now deleted. | U3, owner |
| AI workflows | No `pull_request_target`. The Claude action checks for write access itself. Actions are not pinned to SHAs, and nothing in our YAML restricts who triggers a run. | U2 |
| Deploy workflow | No `permissions` block. The service account secret is pasted into a shell script. Docs-only merges redeploy production. | U2 |
| Dependencies | `npm audit --omit=dev` reports 8 advisories, including one critical and `react-router` at high. | U2 |
| Restaurant logos | The logo host no longer resolves, so every restaurant shows the emoji fallback. | Issue |
| PWA icons | The manifest names two icons that do not exist. | Issue |
| Preview channels | Added in June, then removed in the July pivot. CI does not have them today. | README must not claim them. Issue |

## Decisions for the owner

All five recommendations were approved on 2026-12-26.

| # | Question | Recommendation |
|---|---|---|
| Q1 | Rewrite history to replace the hostname email? | Yes. See the limit noted in U1. |
| Q2 | Tighten the Firestore rules before launch? | Yes. A public README sends strangers to a live app whose sessions can be listed. |
| Q3 | Which design docs to publish? | AHP method, architecture, and decisions log. Hold the rest. |
| Q4 | License? | MIT |
| Q5 | Publish `CLAUDE.md`? | Yes, updated, with `AGENTS.md` as a short pointer to it. It shows how the agents are directed. |

## Units

One branch and one PR per unit, except U1 (force push) and U5 to U6 (GitHub settings).
Work happens in a clone outside OneDrive, because OneDrive sync has broken `node_modules`
and changed file modes in the original folder.

### U1. Rewrite commit identity

1. Save a full `git bundle` backup.
2. In a fresh clone, run `git filter-repo --mailmap` to map the hostname email to the
   owner's GitHub noreply address. No `--replace-text` is needed for secrets. Use it only
   to update the two commit SHAs quoted in the July plan.
3. Verify: same commit count, identical file tree at the tip apart from those SHAs, only
   noreply addresses, gitleaks clean.
4. **Owner yes, then force push `main`.** This triggers a production deploy of the same
   app code.
5. Bring the OneDrive copy to the new history and delete its stale merged branch, so the
   old history cannot be pushed back. Its tracked changes are file modes only.

Limit: GitHub keeps read-only refs for PRs 1 and 2, so the old commits and the hostname
stay reachable from those pages. Removing them means a new repo and losing the PR review
record. Recommendation: accept it, as the other repos in this project did.

### U2. Harden workflows and dependencies

- `claude.yml`: run only when the author is an owner, member, or collaborator. This backs
  up the action's own write-access check.
- `claude-code-review.yml`: skip PRs from forks, which get no secrets and would only fail.
- `deploy.yml` and `pr.yml`: add `permissions: contents: read`. Pass the service account
  through an environment variable, and remove its file even when the deploy fails.
- Skip production deploys for docs-only changes.
- Pin every action to a full commit SHA. Add a Dependabot config for npm and Actions.
- Apply non-breaking dependency fixes. List anything left over.

Done when: PR CI is green, and the next deploy and its boot check are green.

### U3. Close the open Firestore rules gaps

- Split session `read` into `get` (any signed-in user with the ID) and `list` (creator only).
- Require `submittedBy == [request.auth.uid]` and an existing participant on nominations.
- Add emulator rules tests that show both the allowed and the denied cases.
- Owner runs the July `functions:delete` command, or signs in to the Firebase CLI so the
  session can. Done when `functions:list` shows zero.

Done when: rules tests and the smoke test pass, and the owner completes one full loop in
production after the merge.

### U4. README, status, and design docs

README sections: the problem, live link, screenshots, decision loop, architecture and why
it changed, how it was built, status, how to run it. Add `LICENSE`.

- Screenshots come from the emulator with made-up nicknames and restaurants.
- "How it was built" links to the plans, the numbered review-finding commits, and PR 2.
- Status says what works, what is unfinished, and what is next, with links to issues.

| Design doc | Proposal | Scrub needed |
|---|---|---|
| `03-ahp-method` | Publish as `docs/ahp-method.md` | Correct the Cloud Function references |
| `01-architecture` | Publish as `docs/architecture.md` | Light edit |
| `07-decisions-log` | Publish as `docs/decisions.md` | D9 to D11 are each used twice, so renumber |
| `02-data-model`, `04-user-flows`, `05-auth` | Hold | Describe removed or unbuilt behavior |
| `00-overview`, `06-roadmap` | Hold | Covered by the README and issues |
| `NEXT-SESSION-PROMPT` | Hold | Obsolete handoff |

The current `design/` ignore rule matches at any depth, so published docs sit directly in
`docs/`.

### U5. Backlog to GitHub Issues

Runs before U4 merges, so the README can link to real issue numbers. Labels: `bug`,
`enhancement`, `roadmap`, `phase-1`, `phase-2`, `phase-3`. Milestones: one per phase.

In the June roadmap, U2 to U7 and U9 to U11 are in the code. U1 was removed in the pivot,
and U8 stopped working when its logo host went away. Draft list:

| Title | Labels | Milestone |
|---|---|---|
| Restaurant logos never load because the logo host is gone | bug, phase-2 | Phase 2 |
| Installed app has no icon because the manifest icons are missing | bug, phase-1 | Phase 1 |
| Show a "connection lost" message when a live listener fails | bug, phase-1 | Phase 1 |
| Limit which session fields a creator can update | enhancement, phase-1 | Phase 1 |
| Restore PR preview channels on static hosting | enhancement, phase-1 | Phase 1 |
| Deliver nudges to the other person's device | enhancement, roadmap, phase-3 | Phase 3 |
| Tell participants "time's up" when the host moves on | enhancement, roadmap, phase-3 | Phase 3 |
| Clean up old sessions and anonymous accounts | enhancement, roadmap, phase-3 | Phase 3 |
| Add limits on session creation and nominations | enhancement, roadmap, phase-3 | Phase 3 |
| Let an anonymous voter upgrade to a Google account | enhancement, roadmap, phase-3 | Phase 3 |
| Items from the owner's own bug and change list | to assign | to assign |

**Update (2026-12-28):** this draft was replaced by a review of every past plan against the
app. The agreed list is in GitHub as issues 21 to 52.

Each issue gets a description and acceptance criteria. The owner approves the full text
before anything is created. The June roadmap plan then gets a pointer to the issues.

### U6. Go public

1. Run the public hygiene checklist against a fresh clone and report each item.
2. Owner approves the visibility change.
3. Owner approves secret scanning with push protection and Dependabot alerts.
4. Set the description, topics, and website link.
5. Capture what was learned with the compound step.

## Order

U1, then U2, then U3, then U5, then U4, then U6. Each code PR gets a review pass before
the owner is asked to merge.
