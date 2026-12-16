# Changelog

All notable changes to this project are documented here. This project follows
[Semantic Versioning](https://semver.org/).

## [Unreleased]

Post-1.0.0 work: the end-to-end browser run and the Firefox submission. See
[ROADMAP.md](ROADMAP.md).

### Added

- **Create the destination repository from the options page.** Setup no longer dead-ends when the
  account owns no repository yet. `POST /user/repos` creates it with `auto_init: true`, so the
  default branch already exists for the first sync to build on, and the new repository is adopted
  as the destination immediately. A private repository upgrades the requested scope to `repo`.
- **Ranking System v1.0.** XP is now awarded for solving, not for reviewing: 15 XP for a first
  Easy solve, 22 for Medium, 30 for Hard, recorded in a solve ledger with one entry per canonical
  problem (`leetsensei:solves`). Rank, progress, difficulty counts and streaks are all derived
  from that ledger, so no stored total can drift. 12 ranks, Ronin to Shadow Shogun at 15,000 XP.
- **Duplicate-safe by construction.** Re-processing a submission, a second accepted submission for
  the same problem, a sync retry or a queued replay all leave the ledger untouched. Each solve
  stores its awarded XP; a difficulty correction updates the displayed difficulty without ever
  reducing previously awarded XP (schema v2 migration locks in existing v1 awards).
- **Repository creation authorization.** Creating a private repository no longer silently changes
  the stored OAuth scope; the requested scope is persisted only after successful authorization.
- **OAuth device-flow safety.** Cancelling or denying sign-in leaves stored authorization
  settings untouched; invalid, expired and insufficient-permission tokens are reported clearly.
- **API retry policy.** HTTP 422 is a terminal validation error except for a fast-forward ref
  update conflict; 409 is conflict; 5xx/429 remain bounded retries, and non-idempotent repository
  creation is attempted once so retries cannot create duplicates.
- **Truncated tree safety.** Missing paths in a truncated GitHub tree are verified directly;
  restore does too; if verification fails the sync stops with a recoverable error. Concurrent
  writes to a target path are refused and re-run through conflict detection.
- **Licensing transition reconciled.** Proprietary LICENSE, historical MIT notice and CLA draft
  are preserved while local documentation work and source-available wording are kept.
- **Solve-based streaks.** A streak day needs a _new_ unique solve; reviews, re-solves and repeated
  submissions do not count. Streaks use local calendar days, and a manifest-seeded solve carries
  no invented timestamp, so a migration can never fabricate one.
- **Rank-up notice.** Shown once for a genuine threshold crossing, acknowledged through
  `ranking/acknowledge`, and never replayed on refresh or reopening.
- **Migration from existing installs.** The ledger seeds from the manifest's accepted-solve
  records (difficulty kept, timestamps deliberately not invented); the notification cursor starts
  at the seeded rank so history cannot fire a false rank-up.
- **3D samurai dojo hero.** The banner now uses real CSS perspective with per-layer depth, a
  spinning shuriken, a katana slash and a dojo pavilion. All CSS and original SVG, no animation
  library, and flattened under `prefers-reduced-motion`.

### Changed

- The problem cards cut a katana slash across themselves as a review is recorded.
- `overview.progress` is now the derived ranking summary, and the `data/overview` response also
  carries the solve ledger so the compatibility guard can still derive or diagnose.
- The review confirmation no longer claims XP, because reviews no longer award any.
- **The dashboard is now a "Shadow Ronin" dashboard.** A cinematic hero banner, a status panel,
  and a quest board replace the previous table-first layout. The review queue, conflicts and
  history become Objectives, Disputes and a Journal. Search, filters, all three conflict
  decisions and manual review dates are unchanged.
- **Dark is the default theme.** Existing stored preferences are respected; light remains a
  full rice-paper equivalent, and both palettes now meet WCAG AA for body text (measured).
- **New brand mark.** An original crescent-and-katana seal, as SVG, ships with the extension and
  is reused for the app icons, so the mark and the icon cannot drift apart.
- **Motion is CSS-only and opt-out.** Pointer parallax, card tilt, a fog drift and a one-time
  entrance are all disabled under `prefers-reduced-motion` and on coarse pointers.
- **The default theme test was updated** to expect `dark`; the ranking system is covered by its
  own unit suite (XP rates, duplicate and difficulty-correction handling, rank boundaries,
  progress, streaks, ledger validation and migration).

### Fixed

- **Detection no longer depends on LeetCode's verdict panel.** An Accepted submission could be
  silently ignored: the DOM verdict node was a hard gate, so when its locator did not match nothing
  else ran — no `submissionList` call, no sync, and no log line. The panel is now a fast path only;
  while a submit is pending the adapter polls LeetCode's own API on every interval, so a renamed or
  re-rendered result container can no longer stop a sync. Submission-list and details failures are
  reported as diagnostics instead of disappearing, and a click anywhere opens a short scan so a
  label change cannot break the trigger either.
- **First adapter integration tests.** `tests/integration/leetcode-adapter.test.ts` covers accepted
  detection with no verdict node at all, the DOM fast path, the fresh-page no-op, non-accepted
  statuses, a stale accepted row re-validated by `submissionDetails`, API failures surfacing, and
  duplicate suppression. The no-verdict-node case fails against the previous implementation.
- **`ranking/acknowledge` was routed to nothing.** It was declared in the protocol and handled in
  the switch but missing from the background's routing set, so the dashboard's rank-up
  acknowledgement was dropped silently and the banner replayed on every refresh. The routing set is
  now derived from `MESSAGE_TYPES`, and `tests/unit/messages.test.ts` guards the protocol.
- Primary buttons and the brand seal now use a deeper red for filled controls, so white label
  text reaches 5.4:1 (dark) and 8.0:1 (light) instead of 4.17:1.
- The hero block sets an opaque background colour as well as a gradient, so its contrast no
  longer depends on the gradient being painted.
- Decorative kanji (tab and brand marks) are marked `aria-hidden` instead of being announced.
- `verify:dist` now fails when a stylesheet references a missing asset.

## [1.0.0] — 2026-10-21

First release prepared for the Chrome Web Store. The sync engine, accepted-only gate, repository
layout, conflict protection and revision scheduling are unchanged; this release is about making
installation and first-time setup simple and safe to distribute.

### Changed

- **Onboarding is three steps, with no GitHub jargon.** Connect GitHub → choose repository and
  branch → Ready. The permission-scope dropdown is gone from the flow; LeetSensei asks for
  `public_repo` first and only requests broader access if you ask for it.
- **Sign-in completes by itself.** Polling starts as soon as the device code is issued, so
  approving on GitHub is the only manual action. "Copy code & open GitHub" copies the code and
  opens the verification page in one click.
- **Setup is verified before it is called done.** The new `github/check-access` check confirms
  the repository is reachable, that you can push to it, and that the branch exists. Only then
  does the card turn green.
- **Private repositories are an explicit upgrade.** Clicking "Allow private repositories"
  re-authorizes with the `repo` scope; nothing wider is ever requested automatically.
- **Advanced settings are collapsed** behind one disclosure, so a first-time user sees only the
  setup steps.
- **Store builds cannot use personal access tokens.** `npm run release` sets `ALLOW_PAT` to
  false: the token UI is not rendered and the `pat-save` message is rejected. Development
  builds still offer it.
- **A release build refuses to start without an OAuth client id**, so a store package can no
  longer ship an extension that cannot connect.
- Version raised to 1.0.0.

### Added

- `npm run release` — full verification, a release build that requires the client id, and a
  checked archive.
- `github/check-access` message and `SyncCoordinator.checkAccess`, with integration tests for
  write access, a missing branch, a private repository, and a disconnected account.
- A `setup` state (`needs-github` / `needs-repository` / `ready`) on the overview, so the popup
  and the options page always agree on the next action.
- `PRIVACY.md` (also used as the store privacy-policy URL), `docs/STORE_LISTING.md` (listing
  copy, permission justifications, privacy-practices answers), `docs/RELEASE.md` (runbook) and
  `docs/screenshots/README.md`.

### Fixed

- Clicking **Load my repositories** could fail in Chromium-based browsers with
  `Failed to execute 'fetch' on 'WorkerGlobalScope': Illegal invocation`. The GitHub client
  invoked its stored `fetch` as a method, which the browser rejects; every call site now binds
  the global receiver. Covered by regression tests that reproduce the platform brand check.

## [0.1.0] — 2026-10-21

First working implementation. Everything below is covered by the automated suite
(427 tests across 28 files); nothing is published to a browser store yet.

### Added

**Foundation**

- Strict TypeScript project bundled with esbuild into classic `iife` scripts, so one code
  base produces Chrome MV3 (`service_worker`) and Firefox MV3 (`background.scripts`) builds
  from a single manifest builder that validates its own output.
- Vitest, ESLint and Prettier, with a `npm run verify` gate and a CI workflow.
- Dependency-free PNG icon generation. The extension ships **no runtime dependencies**.

**LeetCode adapter**

- Accepted-only detection, enforced twice: the page verdict classifies the outcome, and the
  submission record is re-checked before anything leaves the browser.
- Source code, language, problem id, title, difficulty and official topic tags read from
  LeetCode's own GraphQL API as a same-origin request. No cookie access, no password.
- Unsupported languages and extraction failures are reported explicitly; nothing is guessed
  and nothing is uploaded.
- The three queries used were validated against the live `leetcode.com/graphql` endpoint, and the
  page itself was inspected in a real browser session: the submit control, the absence of a
  verdict node before submitting, and LeetCode's `data-e2e-locator` convention are all
  live-verified. The verdict scan now uses that attribute instead of guessed class names, and a
  candidate node longer than 200 characters is ignored so prose mentioning "Time Limit Exceeded"
  cannot be misread as a verdict.

**Organization**

- Deterministic tag → folder mapping (`Hash Table` → `Hash-Table`), Unicode-safe and
  collision-safe, with Windows reserved-name and path-traversal protection.
- One canonical submission record produces every category copy, plus a per-problem README
  whose approach, complexity and notes survive every sync.
- Versioned manifest with validation and migration, tracked by sha256 and Git blob id.

**GitHub sync**

- OAuth **device flow** (no client secret) plus a fine-grained personal access token fallback.
- One submission → one commit through the Git data API; `force` is never sent.
- Three-way conflict detection with **Replace**, **Save version** (preserving the repository
  copy under a dated name) and **Cancel**. Nothing is overwritten silently.
- Bounded retry with exponential backoff and `retry-after`; rate limits, expired tokens,
  offline conditions and concurrent pushes all handled explicitly.
- Post-write verification: local state advances only after a commit is confirmed on the
  branch. An unconfirmed write is reported as unconfirmed, never as success.
- Idempotent by construction — content-addressed blobs mean a repeated event creates no
  duplicate files.
- Never deletes files; obsolete category copies are kept for review.

**Revision tracker**

- Interval ladder (default 1, 3, 7, 14, 30 days) with **Easy** advancing, **Hard** holding and
  **Again** resetting, plus a manual next-review override.
- Dashboard queue with overdue / due today / upcoming buckets, review history and a due count
  badge.
- Local state as the primary store, mirrored to `.leetcode-tracker/revisions.json` after each
  change, with a restore flow for reinstall or a new device.

**User interface**

- Popup (connection, last sync, per-category status, conflicts, quick actions), dashboard
  (problems, filters, review queue, conflicts, history) and options (account, destination,
  synchronization, revisions, data control, diagnostics, privacy).
- Loading, empty, error, partial-success and conflict states throughout; keyboard accessible;
  destructive actions confirmed. All text is rendered with `textContent` — no HTML injection
  path exists.

### Security

- No telemetry, no analytics, no third-party network destination.
- Minimal permissions (`storage`, `alarms`, LeetCode and GitHub hosts only) with a restrictive
  CSP; the build fails if either regresses.
- Token redaction in logs, no credentials in exports, no credentials in the repository.
- Path validation before any API call; untrusted payloads validated at every boundary.

### Verified in a real browser

- The unpacked build loads in Chromium (Chrome for Testing) with **0 runtime errors, 0 manifest
  errors and 0 install warnings**.
- The popup, dashboard and options pages all render, apply the shared theme (including the dark
  colour scheme) and communicate with the background service worker.
- Screenshots from that session are in [docs/screenshots](docs/screenshots) and the README.

### Known limitations

- Verdict detection depends on LeetCode's page markup for the trigger; everything after that
  uses the API. The page structure and submit control are live-verified, but the verdict
  container that appears _after_ a submission is not — see
  [docs/TESTING.md](docs/TESTING.md#verification-levels).
- A full end-to-end sync (Accepted submission into a real repository) has not been performed:
  it needs a GitHub account and an accepted submission.
- The Firefox bundle builds and passes output verification but has not been loaded in Firefox.
- Populated screenshots are not available yet, because they need synced data.
- Safari and mobile browsers are not supported.
