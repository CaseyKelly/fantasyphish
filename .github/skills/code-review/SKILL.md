---
name: code-review
description: Project-specific conventions and pitfalls to check for when reviewing pull requests in this repository. Use this whenever reviewing a pull request or diff in this codebase.
---

FantasyPhish is a Next.js 16 (App Router) fantasy game for Phish fans: users
pick 13 songs per show, a cron job scores picks progressively as the setlist
comes in from phish.net, and results feed tour leaderboards and achievements.
The full architecture is documented in `CLAUDE.md` and `AGENTS.md` at the repo
root — read those first for broader context. This skill lists the things
generic review misses because they're specific to this codebase.

## Pick locking must not be bypassable

Picks lock at the show's lock time (its override, else 7 PM in the venue's
timezone) or when its setlist starts (`src/lib/show-lock.ts`). Flag any change
that:

- Saves a player's picks anywhere but `savePicks()`/`writePicks()`
  (`src/lib/submissions.ts`),
  or without `checkPicks()` first — that's where the lock, the pick rules
  and the song check live, and where the old picks are replaced in the same
  transaction as the new ones.
- Computes a lock time from the server's local time or the browser's
  timezone instead of the show's `timezone` (falling back to
  `getTimezoneForLocation(show.state)`).
- Derives a show's calendar date with anything other than
  `showDate.toISOString().split("T")[0]` — `showDate` is stored as UTC
  midnight, so local-time date methods can shift it by a day.

## Scoring rules and progressive scoring

`src/lib/scoring.ts` (`scoreSubmission()`, the pure points rule) and
`src/lib/show-scoring.ts` (`scoreShow()`, which fetches, scores and
finalizes, and `resetShow()`) implement the scoring. Routes only call these;
flag a route that fetches a setlist, scores, or writes pick/submission
scores itself.
Points are fixed: each set opener pick (first song of the set it was picked
for, one opener pick per set) = 3, encore (any encore song) = 3, each regular
pick played anywhere = 1. An opener/encore pick that misses its slot but is
played anywhere still earns 1 (the slot is a bonus, never a penalty).
`wasPlayed` is the pick's outcome (CONTEXT.md): `true` once played anywhere,
`false` once missed (its full points are out of reach), `null` while pending.
Slot hits come from `isSlotHit()`. Pages draw picks from `pickView()`
(`src/lib/pick-view.ts`) and never read `wasPlayed`/`pointsEarned` themselves. A show's `setCount` (1-3, default 2) decides how
many opener picks it has; regular picks fill out the 13 (11 / 10 / 9), so the
max is 17 / 19 / 21 per show. Pick composition rules live in
`src/lib/pick-rules.ts`. Flag:

- Any change to those point values or to what counts as opener/encore that
  isn't called out as an intentional rules change in the PR description.
- Matching a pick to a setlist song anywhere but `matchPick()`/`isSameSong()`
  in `src/lib/setlist-matching.ts` — raw string equality misses
  punctuation/case variants and silently costs users points, and a second
  copy of the slot rules (e.g. in a page) drifts from what scoring awards.
- `getSetlist(...)` calls in the scoring path without `{ noCache: true }` —
  cached setlists mean picks stop scoring mid-show.
- Changes that reset or ignore `Submission.lastSongCount` (outside
  `resetShow()`), or that overwrite
  `Pick.wasPlayed` from `true` back to `false`/`null` on a later scoring pass.
- Scoring that stores `Pick.wasPlayed = false` before the pick's full points
  are out of reach. An opener pick is missed once its slot settles; encore and
  regular picks stay `null` (pending) until the show is final, since more
  songs can follow. A missed opener pick still flips to `true` (1 point) if
  it's played later, so `false` never means 0 points for good until
  `Submission.isScored`.
- A page that works out a pick's outcome or label itself instead of drawing
  the row `pickView()` built for it.

## When a show becomes final

A show becomes final (`isComplete`) only through `scoreShow()` in
`src/lib/show-scoring.ts`, once `isReadyToFinalize()` in
`src/lib/show-state.ts` says it has gone long enough without a new song: 60
minutes after the last song with an encore, 3 hours without one.
`Show.lastSongAt` resets whenever the setlist changes. Flag any other code
that sets `isComplete` (it would skip settling picks and scoring
submissions), any change that makes a show final as soon as an encore
appears, or that stops resetting `lastSongAt` when songs are added
(multi-song encores would get cut off).

## Completed shows are frozen

`src/app/api/sync-tours/route.ts` must skip shows where `isComplete` is
`true` — their setlist/score data comes from the scoring cron, and a sync
would overwrite it. Flag any new write path to `Show` (sync, admin tooling,
scripts) that doesn't respect this unless it's an explicit admin action like
`reset-show`.

## Cron routes

Cron endpoints (`score`, `sync-tours`, `sync-song-stats`,
`award-achievements`, `send-reminders`) run on Vercel cron. For a new or
changed cron route, check that it:

- Is served by `cronRoute()` from `src/lib/cron.ts` with its own
  `CRON_JOBS` entry, and holds no logic of its own (one library call).
  `cronRoute()` authenticates before doing any work: it requires
  `Authorization: Bearer ${CRON_SECRET}` (Vercel sends this header on cron
  invocations when `CRON_SECRET` is configured) and fails closed when the
  secret is unset. Flag a cron route that bypasses it or rolls its own
  check, especially one that accepts a `User-Agent` such as `Vercel-Cron` as
  proof of origin (any caller can set it) or that allows requests when the
  secret is missing.
- Declares `needsActiveTour: true` on its entry where the job only matters
  during an active tour, instead of checking for one in the job.
- Lets failures throw. Flag a job that catches a database connection error
  and reports success or a skip: `cronRoute()` turns a throw into a 500 and
  a failed Sentry check-in, and a skip would hide a database outage.
- Wraps every Prisma call in `withRetry(..., { operationName })` from
  `src/lib/db-retry.ts`; Neon connections drop transiently and an unwrapped
  call fails the whole run.
- Stays idempotent: running it twice must not double-award achievements,
  double-count points, or duplicate rows.

## Achievements are idempotent

Every award goes through `grantAchievement()` (or `earnAchievement()` for one
player) in `src/lib/achievement-awards.ts`, which inserts with
`skipDuplicates`. Flag new code that writes `UserAchievement` rows directly:
the `@@unique([userId, achievementId])` constraint turns a second award into
a Prisma `P2002` error that can fail a scoring or cron run. Show-pick
achievements must be defined in `SHOW_PICK_RULES` so scoring and the daily
cron award by the same rule.

## Database changes need a migration

Schema changes to `prisma/schema.prisma` must ship with a new directory under
`prisma/migrations/` generated by `npm run db:migrate` — the build runs
`prisma migrate deploy`, so a schema edit without a migration (i.e. made with
`db:push`) never reaches production. Also flag migrations that drop or
rename columns still read by code in the same PR, or that aren't safe to run
against existing production rows (e.g. adding a `NOT NULL` column with no
default).

## Auth and private pages

- Owner-only pages (e.g. `/submissions`) must gate on
  `isPrivateViewerOwner()` from `src/lib/private-access.ts`, which fails
  closed when `PRIVATE_VIEWER_EMAIL` is unset. Never hardcode an email or
  fall back to "allow" when the env var is missing.
- Every admin endpoint under `src/app/api/admin/` must start with
  `requireAdmin()` (`src/lib/require-admin.ts`), and every other admin check
  must use `isAdmin()` (`src/lib/admin.ts`), never `session.user.isAdmin`
  directly (that is the impersonated player's flag). Admin status never comes
  from the request body.
  `User.isAdmin` is separate from private-viewer access.
- While an admin impersonates a user, `session.user` (`id`, `username`,
  `isAdmin`) is the impersonated user's, and the real admin lives in
  `session.impersonating` (`originalUserId`, `originalUsername`,
  `originalIsAdmin`). Impersonating never changes whether you're an admin,
  so every admin route, `stop-impersonate` included, works while the session
  user is a non-admin. Anything sent to "you" (a test push, a dry-run
  reminder) must use `requireAdmin()`'s `adminId`, not `session.user.id`.
  Do flag a change that trusts `session.impersonating` without it having
  been set by the `impersonate` flow in `src/lib/auth.ts`, or that drops it
  so "stop impersonating" can't restore the admin.

## API route conventions

- Validate request bodies with Zod (see `src/app/api/picks/schema.ts`).
- Return errors as `NextResponse.json({ error }, { status })` with a
  non-200 status — not a thrown error left unhandled.

## e2e tests share one database

CI runs Playwright spec files across 4 workers against a single Neon branch.
New or changed specs under `tests/e2e/` must generate unique
usernames/emails with `uniqueUsername()` from `tests/e2e/helpers/fixtures.ts`
and must not hardcode a `showDate` already reserved in the note atop
`tests/e2e/shows.spec.ts` — collisions show up as flaky failures in other
spec files, not in the one that caused them.

## Non-goals for this skill

Don't re-review formatting, lint, or type errors that `npm run lint`,
`npm run format`, and `npm run typecheck` already catch, and don't review
`package-lock.json` or Renovate dependency bumps beyond checking that the
lockfile change matches the `package.json` change.
