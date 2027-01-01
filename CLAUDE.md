# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

FantasyPhish is a fantasy game for Phish fans. Users pick 13 songs before each show (one opener per set, an encore, and regular picks), score points when they play their picks, and compete on tour leaderboards. The app uses progressive scoring with timezone-aware locking, achievements, and real-time updates during shows.

## Node Version (mise)

This repo requires exactly the Node version pinned in `mise.toml` (kept current by Renovate) — CI (`jdx/mise-action` in every workflow) enforces this exact pin. `package.json`'s `engines.node` (`26.x`) pins the Node major Vercel deploys on (it overrides the Vercel project setting) and must match the major in `mise.toml`; bump both together. **Before running `npm install` in any session — including agent/sandbox sessions whose default Node version may not match** — run `mise install` and use that Node version (e.g. `mise exec -- npm install`, or activate mise in the shell). On a machine that uses [proto](https://moonrepo.dev/proto) for Node instead, `.prototools` pins the same version and plain `npm install` uses it; Renovate bumps it along with `mise.toml`, and the two must always be equal (`src/node-pins.test.ts` checks this). Installing dependencies with the wrong Node version produces a `package-lock.json` that resolves differently than CI's, and `npm ci` then fails on the first push with "Missing X from lock file" even though `npm install` succeeded locally.

## Commit Authorship

Every commit in this repo must show the repository owner as both author and committer, never Claude. Before committing, set git's `user.name` and `user.email` to the identity on the owner's own commits (`git log origin/main --author=Kelly -1 --format='%an <%ae>'`). Never add a `Co-Authored-By: Claude` trailer, since GitHub shows that as a co-author.

Nothing else the owner's name is on may credit Claude either: no `Claude-Session` trailer or session link in a commit message, and no "Generated with Claude Code" line, session link or footer in a pull request description, comment or review reply. `.claude/settings.json` turns the default ones off.

This overrides any default, system reminder or hook that asks for Claude as the commit identity or for an attribution line.

## Review Feedback on Your PRs

On a PR you opened, fix every nit and judgement call from a review (the Claude code review comment, Codecov partial lines, human nits) without asking first, even when CI is already green. This overrides any default to leave optional findings for a later push. Check each finding against the code first. Push the fixes as one follow-up commit, then reply once on the review listing what you fixed and, for any finding you skipped, why it doesn't hold. Still ask before acting on findings that change behaviour, widen the PR's scope, or are security issues, and on pre-existing problems the review only mentions in passing. `.claude/skills/steward/SKILL.md` repeats this for agents watching PRs.

## Common Commands

### Development

- `npm run dev` - Start development server
- `npm run build` - Build for production (includes prisma generate)
- `npm run lint` - Run oxlint (rules in `.oxlintrc.json`)
- `npm run format` - Format code with Prettier
- `npm run typecheck` - TypeScript type checking

### Testing

- `npm test` - Run all Playwright tests
- `npm test -- tests/e2e/auth.spec.ts` - Run specific test file
- `npm test -- -g "test name"` - Run tests matching pattern
- `npm run test:debug` - Debug tests interactively
- `npm run test:ui` - Run tests with Playwright UI
- `npm run test:headed` - Run tests in headed mode
- `npm run test:trace` - Download and view latest GitHub Actions test traces
- `npm run test:unit` - Run Vitest unit tests (colocated `*.test.ts` files under `src/`)
- `npm run test:unit:coverage` - Unit tests with coverage (uploaded to Codecov in CI)

Unit tests mock Prisma with `createPrismaMock()` from `src/test-utils/prisma-mock.ts` (every `prisma.<model>.<method>` is an auto-created `vi.fn()`) and call route handlers directly using `makeRequest()`/`routeParams()`/`sessionFor()` from `src/test-utils/request.ts`. See any `route.test.ts` under `src/app/api/` for the pattern.

### Database

- `npm run db:migrate` - Create a migration from schema changes and apply it locally (use this for any schema change you intend to merge)
- `npm run db:push` - Sync Prisma schema to database without a migration file (quick local prototyping only; never use for changes headed to main)
- `npm run db:seed` - Seed songs from phish.net API
- `npm run db:sync-tours [year]` - Sync tour/show data for specific year
- `npm run db:branch` - Neon branching commands (create, reset, list)
- `npm run db:restore-from-prod` - Restore local DB from production

### Utilities

- `npm run watch:scoring` - Watch and debug scoring cron locally

## Code Architecture

### Core Data Flow

**Pick Submission → Locking → Progressive Scoring → Achievements**

1. Users submit picks before show locks (7 PM venue timezone unless overridden, or when the setlist starts)
2. Cron job (`/api/score`) runs every 10 minutes during active shows
3. Fetches setlist from phish.net API progressively
4. Updates scores as new songs are added
5. Awards achievements inline during scoring
6. Show becomes final 60 minutes after its last song once there's an encore, or 3 hours after it without one

### Scoring System (`src/lib/scoring.ts`)

`scoring.ts` is the points rule and nothing else; `show-scoring.ts` does everything around it:

- `scoreSubmission(picks, parseSetlist(setlist), { isFinal })` - Pure: what each pick earns against the setlist so far (opener, encore, regular). Which setlist song a pick matches comes from `matchPick()` (see Setlist Matching)
- `scoreShow(showOrId, { finalize })` (`src/lib/show-scoring.ts`) - Fetches the setlist fresh from phish.net (`noCache`, UTC date), scores every submission (each submission's picks and total in one transaction) and makes the show final when it's time. Returns `not_found`/`already_final`/`no_setlist` without writing anything. The cron and the admin "Finalize" and "Rescore" actions are thin callers
- `scoreShow(showId, { rescore: true })` - The admin "Rescore" on `/admin/complete-shows` (`/api/admin/rescore-show`), for a setlist phish.net corrected after the show became final, which the cron never rechecks. Scores every submission again in place: the show stays final, and points never drop to zero along the way as they do with a reset
- `scoreLockedShows()` - The scoring cron's job: `scoreShow()` on every show the cron checks (`showsToScoreWhere()`), one at a time
- `resetShow(showId)` - The admin "Reset": clears every pick, total and the saved setlist in one transaction (see Show State). A show more than 24 hours past its lock time would then count as stalled, which the cron skips, so it's scored again and made final right after the reset
- `Submission.lastSongCount` is each submission's progress marker, so a run that dies partway still rescores the submissions it didn't reach
- When a show becomes final is decided in `src/lib/show-state.ts` (see Show State)

**Points:**

- Set opener (first song of each set, one pick per set): 3 points each
- Encore (any song in an encore, a second or third encore included): 3 points
- Regular (fills the rest of the 13 picks, anywhere): 1 point each
- An opener/encore pick played outside its slot still earns 1 point, like a regular pick (the slot is a bonus, never a penalty)
- `Pick.wasPlayed` is the pick's outcome (terms are defined in `CONTEXT.md`): true once it's played anywhere, false once it's missed (its full points are out of reach), null while it's pending. A slot hit is `isSlotHit()` (`pointsEarned` reached the full 3), which drives PERFECT_OPENER/PERFECT_CLOSER and profile hit rates
- Maximum depends on `Show.setCount`: 17 (1 set), 19 (2 sets, the default), 21 (3 sets) - see `getMaxPoints()`

**Set counts (`src/lib/pick-rules.ts`):**

- `Show.setCount` (1-3, default 2) is set by admins on `/admin/shows`; sync-tours never touches it
- Each opener pick stores which set it's for in `Pick.openerSet` (picks made before this existed are set 1 openers)
- `validatePicks()` is the single source of truth for a valid submission's composition; `picksSchema` (`src/lib/submissions.ts`) is the request shape both routes parse
- Once a show has any submission its set count can only go up (lowering returns 409; nothing changes after lock). Raising leaves existing submissions short an opener: they keep scoring as saved, `getPickUpdateNeeded()` flags them, and the picker shows a banner asking the user to add the new set opener and drop the extra regular pick(s)
- A set's opener slot settles once the set starts, a later set or the encore starts without that set, or the show is final; an unplayed pick is then missed but still flips to 1 point if the song is played later
- An encore or regular pick that hasn't been played stays pending until the show is final, since more songs can follow

### Saving Picks (`src/lib/submissions.ts`)

The only way a player's picks are saved (terms are defined in `CONTEXT.md`). `/api/picks` and guest registration (`/api/auth/register`) both use it:

- `checkPicks()` - Whether picks can be saved: the lock first (`isShowLocked()`), so a locked show says so whatever was sent, then `validatePicks()`, then that every song is in the catalog ("Unknown song")
- `savePicks()` - Creates or replaces a player's submission and its picks in one transaction, all or nothing. An upsert, retried once on a duplicate-key error, so two first saves at once land on one submission. Never write `Submission`/`Pick` rows for a player's picks anywhere else
- `writePicks()` - The same save inside a transaction already open (registration creates the player in the same one)

### Show Lock (`src/lib/show-lock.ts`)

A show's lock time is its override, else 7 PM in the venue's timezone. A show is locked once that time passes or its setlist has started, whichever is first (terms are defined in `CONTEXT.md`). Every lock check and lock-time write goes through this module:

- `isShowLocked()` - Whether picks are closed (picks, guest registration, set count, picker pages)
- `hasLockTimePassed()` / `lockTimePassedWhere()` / `lockTimeAheadWhere()` - Clock only (scoring, leaderboards, streaks, reminders, results), so an early start doesn't affect these until the lock time
- `hasStarted()` - Saved setlist first, then phish.net from the show date on; fails open if phish.net is down. A locked show can be reopened with an override only until it has started
- `computeLockTime()` - The lock time to store (override, else 7 PM venue time); every write of `Show.lockTime` goes through it, and the column is required
- `useShowStatus()` (`src/hooks/useShowStatus.ts`) - Browser side: the server's show status (see Show State), moving from open to locked when the lock time passes
- `getTimezoneForLocation()` (`src/lib/timezone.ts`) - Maps state/province to IANA timezone

### Standings (`src/lib/standings.ts`, `src/lib/leaderboard.ts`)

The live leaderboard, tour history (`/leaderboard/history`) and completing a tour (`changeTourStatus()`) all rank players the same way (terms are defined in `CONTEXT.md`). `standings.ts` holds the rules and is pure; `leaderboard.ts` holds the queries that feed it:

- `standingsFrom()` - Ranked standings from each player's submissions: totals through `playerStats()` (so only counted submissions add up), then `rankStandings()`. Every standings query ends here
- `rankStandings()` - Competition ranking: ties share a rank and the next rank skips (1, 1, 3), no tiebreakers
- `isOnPodium()` - Ranks 1-3, so a tie can put more than three players on the podium
- `tourSubmissionWhere()` / `showSubmissionWhere()` - What counts for one tour or one show: counted submissions (`countedSubmissionWhere()`, see Player Stats). Standings are always one tour's; there are no all-time standings
- `tourLeaderboard(tourId)` / `showLeaderboard(showId)` - The leaderboard's two views, each player with their picks and streak
- `getTourStandings()` - A tour's standings without picks; history recomputes these on every request (nothing is stored when a tour closes)
- Both leaderboard pages load through `loadLeaderboard(tourId)` (`src/app/(main)/leaderboard/leaderboard-data.ts`), null for an unknown tour: the tour card (the tour with its next open show, and `podiumAwarded` once it's completed or closed), the tour's standings and podium (`isOnPodium()`), and its last locked show (`lastLockedShow()`, see Schedule) with that show's standings, podium and setlist. The same tour gets the same card on both pages, and `LeaderboardClient` only draws what the loader decided (it imports the loader's types, never a rule)
- `HotDogPodium` (`src/app/(main)/leaderboard/HotDogPodium.tsx`) draws the podium for every show and for a completed tour: the players ride Phish's flying hot dog, first place up front, at most three drawn and named per rank, then "+N more" (the table lists everyone). A closed tour gets the classic `Podium` instead, except the New Year's run. `loadLeaderboard()` decides (`hotDogPodium` on the tour card). Either one needs three players in the standings and, for a show, a point scored
- `podiumGroups()` (`src/app/(main)/leaderboard/podium-groups.ts`) - Groups a podium by rank for both podiums, ties together
- An active tour opens on the Show view ("This Show"), with a toggle to its standings. Before its first show locks there is no Show view, so the page is just the tour with no toggle
- `/leaderboard` shows `currentTour()` only, and nothing when there is none. `/leaderboard/[tourId]` serves only a tour whose podium is awarded and 404s for any other

### New Year's Run (`src/lib/nye-run.ts`)

The leaderboard's extras for the 2026 New Year's run at Madison Square Garden (Dec 30 to Jan 2, the last night being Phish's 100th show there). No other tour gets them, and another year's run means changing the dates in this module:

- `isNyeRun()` - Goes by the tour's start date, not its name. `loadLeaderboard()` puts it on the tour card, and `LeaderboardClient` then hangs `HundredShowsBanner` beside the title. It also keeps the hot dog podium on the run once the tour is closed (see Standings)
- `newYearDuring()` - Midnight in New York for the Dec 31 show, null for any other. The hot dog podium counts down to it

### Player Stats (`src/lib/player-stats.ts`)

A player's numbers on the leaderboard, `/results` and the profile all come from here (terms are defined in `CONTEXT.md`). Every function takes all of a player's submissions and keeps only the counted ones itself, so no caller decides what counts:

- `isCounted()` / `countedSubmissionWhere()` - Counted: scored, or the show's lock time has passed. The same rule in memory and as a Prisma filter; Standings builds on the filter
- `playerStats()` - Shows played, total and average points, accuracy (played picks over the picks actually made, so a pending pick counts as not played yet) and best show
- `pickBreakdown()` - The profile's hit rates by pick type (slot hits for opener and encore) and song stats

### phish.net API Integration (`src/lib/phishnet.ts`)

All external setlist/show data comes from phish.net v5 API:

- `getSetlist(showDate, { noCache: true })` - Fetch setlist (use noCache during scoring). phish.net returns every act that played that date (side projects, guest appearances) and has no artist filter for it, so `getSetlist()` keeps only Phish's rows (`PHISH_ARTIST_ID`)
- `normalizeSongName()` - Normalize for comparison (lowercase, trim, no punctuation)
- `getShowsByYear(year)` - Fetch all shows for tour sync (`/shows/showyear`, never cached). Unlike the other helpers it throws on failure instead of returning empty, so a phish.net outage fails the sync rather than looking like a year with no shows
- `getSetlistSongsByYear(year)` - Every song Phish played in a year, in one request. Throws on failure like `getShowsByYear()`
- `getAllSongs()` - Fetch all songs for seeding/stats

### Setlist Matching (`src/lib/setlist-matching.ts`)

Which setlist song each pick matches (terms are defined in `CONTEXT.md`). Scoring and the results page both go through here, so a pick's points and where the page shows it always agree:

- `isSameSong()` - Two names are the same song apart from case, punctuation and spacing (`normalizeSongName()`); picks never match on slug or phish.net id
- `songMatcher(names)` - Returns a function that says whether a song is one of these, by the same rule. For checking many songs at once
- `songsInPlayOrder()` - A setlist's songs by set (the numbered sets, then each encore in turn), then position
- `hasEncore()` - Whether a setlist has an encore song yet, which decides how long a show waits to become final (see Show State). An encore is phish.net's set `e` or a later one (`e2`, `e3`), and a song in any of them is in an encore pick's slot. Never work out what a set label means anywhere else
- `matchPick()` - Where a pick was played: its slot when it landed there (the first song of the picked set, or any encore), else its first play, else null
- `parseSetlist()` - Each set's opener, the encore songs and every song, for scoring and logs
- `setlistView()` - A saved setlist ready to show: HTML stripped, grouped into named sets in play order ("Set 1", "Encore", "Encore 2"), each song carrying the `pickId` of the pick that matched it. Show results, `/leaderboard` and `/leaderboard/[tourId]` all use it; pages only draw what the server named and matched, labelling each song from that pick's row in the pick view

### Pick View (`src/lib/pick-view.ts`)

How a player's picks for one show are doing, built on the server for every page that shows them (show results, `/results`, the picker's locked panel through `loadPicker()`, the leaderboard's per-show picks, `/submissions`). Pages draw it and never read `wasPlayed` or `pointsEarned` themselves. Why the pick pages share this rather than a page component is in `docs/adr/0002-pick-pages-share-the-pick-view-not-a-page.md`:

- `pickView(submission, show)` - `{ openers, encore, regulars, totalPoints }`: openers in set order, the encore (or null), regular picks by name. Each row is `{ id, songName, label, outcome, points }`, its outcome pending, missed, played or slotHit from what scoring stored. Needs no setlist
- `pickRows()` - Every row of a view, for counts
- `isPlayedElsewhere(outcome, hasSlot)` - Whether an opener or encore pick was played outside its slot. Pages ask this rather than checking the outcome themselves
- `<PickOutcomeMark outcome points hasSlot />` (`src/components/PickOutcomeMark.tsx`) - How every page draws an outcome (○ pending, ✗ missed, ✓ played or slot hit, with the points), with a screen reader label. Pages pass `hasSlot` for opener and encore picks, so one played outside its slot (1 point) is yellow and says "Played elsewhere"; green means full points. Pages color the pick around the mark the same way
- `useLiveRefresh(refetch, active)` (`src/hooks/useLiveRefresh.ts`) - Refetches every minute and when the player comes back to the tab, while `active` (a show isn't final yet). `/results`, `/results_detail` and the picker's locked panel use it

### Show Results (`src/lib/show-results.ts`)

What one show's results page (`/results_detail/[showId]`) shows whoever opens it (terms are defined in `CONTEXT.md`). The page is public: signed out, or without picks, it is the same page with no picks.

- `loadShowResults(showId, userId)` - The show with its status (`clockShowStatus()`), whether the visitor is signed in, their own submission and pick view (`EMPTY_PICK_VIEW` when they have none, or `userId` is null) and the setlist with their picks matched. Null for an unknown show. Reads only the database, never phish.net
- The page loads its first view on the server with it and 404s for an unknown show. `GET /api/results/[showId]` returns the same data to anyone, for the page's refresh and the picker's locked panel. Having no picks is not an error: it 404s only for an unknown show
- The page always shows the visitor's own picks, whoever's leaderboard row they came from. Nothing takes another player's id, so an admin sees someone else's picks only by impersonating them
- The page draws whatever the last answer said, so it never decides who is signed in. Without picks the picks card links to sign in (signed out) or to the picker (signed in, picks still open), or says the player made none. A sign-in link carries a `callbackUrl` back to the picker while picks are open, else back to the page
- A player whose session ends mid-show sees the sign-in link in place of their picks at the next refresh, and the page keeps following the show. The picker's locked panel has no signed-out view, so it keeps the picks it has and takes only the status

### Progressive Scoring Cron (`/api/score/route.ts`)

Runs every 10 minutes while a tour is active (`needsActiveTour`, see Cron Jobs), as `scoreLockedShows()`:

1. Find shows with `lockTime <= now` and `isComplete = false`
2. Fetch fresh setlist with `{ noCache: true }`
3. Score all submissions progressively
4. Award show-pick achievements via `awardShowPickAchievements(show.id)` (see Achievements)
5. Set `lastSongAt` whenever the setlist's songs change
6. Make the show final once it has gone long enough without a new song (see Show State)
7. Catch song stats up with a show that became final lately (`syncStatsAfterShow()`, see Song Stats Sync). A failure here is logged and never fails the scoring run

Shows still without a setlist 24 hours after their lock time are no longer checked (`showsToScoreWhere()`); they stay listed on `/admin/complete-shows` as "No setlist 24h after lock".

### Tour Status (`src/lib/tour-status.ts`)

A tour moves forward only: **Upcoming** (`FUTURE`, synced from phish.net) → **Active** (becomes the current tour, crons run) → **Completed** (podium awarded, the leaderboard shows final results) → **Closed** (moved to History). Terms are defined in `CONTEXT.md`. Admins move tours on `/admin/tours`; there are no scripts for it.

- `nextTourAction()` - The one step a tour can take next. An active tour that's over (it has shows, all final) and that nobody played is closed straight away (no podium to award)
- `tourActionBlocker()` - Why that step can't be taken now: only one tour is active at a time, and a tour completes only once every show is final. The page disables the button with this reason and the API returns it as a 409
- `changeTourStatus()` - The only way a tour's status changes (`/api/admin/tour-status`). Never write `Tour.status` anywhere else. Completing awards the podium its placement achievements first, then changes the status, so a failure leaves the tour active to retry. Activating re-checks for another active tour inside the same serializable transaction as the write, so two admins can't activate two tours at once
- `getTourOverviews()` - Every tour with its progress, next step and blocker, read the same way `changeTourStatus()` reads them; `/admin/tours` shows this
- `getUpcomingTourWarnings()` - Upcoming tours with a show locking within a week (or in the last day), shown on `/admin` and `/admin/tours` so the next tour gets activated before its shows need scoring
- Tour status never gates picks; it decides what the leaderboard shows, what History lists, and whether the crons run
- Which tour the main leaderboard shows is `currentTour()` (see Schedule): a completed tour's podium stays up until it's closed or the next active tour is under way

### Show State (`src/lib/show-state.ts`)

A show is **Live** once it has started and isn't final, and **Final** once its results won't change (`Show.isComplete`; terms are defined in `CONTEXT.md`). Nothing stores a status: it is worked out from the setlist and `Show.lastSongAt`.

- `showStatus()` - Where a show is for players: `open`, `locked` (before the first song), `live` (the saved setlist has a song) or `final`. The server works it out and hands it to the browser (`toClientShow()`, show results, `/results`, the leaderboards); clients render from it and never work out live or final from `isComplete` or the setlist themselves. `clockShowStatus()` (`src/lib/show-lock.ts`) is the same with the clock-only lock, for polled and list pages, so they never call phish.net
- `laterStatus()` - Merges two answers about a show so a page never moves it backwards (the picker's lock-time flip plus its `/api/results` refresh). A lock override can still reopen a locked show before it starts; pages see that on their next load
- `isReadyToFinalize()` - Final 60 minutes after the last song once there's an encore (`ENCORE_FINAL_DELAY_MS`), or 3 hours after it without one (`NO_ENCORE_FINAL_DELAY_MS`); any setlist change restarts the wait
- `nextLastSongAt()` - The `lastSongAt` to store after a fetch: now if the songs differ from the saved setlist
- `scoreShow()` (`src/lib/show-scoring.ts`) is the only way a show becomes final, from the scoring cron or the admin "Finalize" action (`finalize: true`), so a final show always has every pick settled and every submission scored. Never set `isComplete` anywhere else
- A rescore that finds different songs moves `lastSongAt` to now. The show stays final, and it gives `syncStatsAfterShow()` another 24 hours to catch song stats up with the corrected setlist
- `resetShow()` (`/api/admin/reset-show`) is the only way out of final: it returns the show to locked and not started, all or nothing. A show more than 24 hours past its lock time is then scored and made final again straight away
- The module has no server imports, so client components (the admin countdown) use it too

The picker heading for each status is `ShowStatusHeading` (`src/components/ShowStatusHeading.tsx`): "Make Your Picks", "Picks Locked", "Show In Progress" with the LIVE badge, or "Final Results" with a link to the results. Only a signed-in player with saved picks gets the picker's live and final updates without a reload (the locked panel is what refreshes).

### Schedule (`src/lib/schedule.ts`)

Which show and which tour the app is about right now (terms are defined in `CONTEXT.md`). Every page asks here instead of writing its own show or tour query:

- `currentShow(now, { tourId? })` / `currentShowWhere()` - The earliest show that isn't final, live or still open, skipping stalled shows (no setlist 24 hours after lock). `/picks`, the home page's guest picker and `/submissions` use it; `showsToScoreWhere()` builds on the same filter
- `nextOpenShow(now, { lockWithinMs?, tourId? })` / `openShowWhere()` - The earliest show not final whose lock time is still ahead (clock only, like `hasLockTimePassed()`). The leaderboard's tour card (`tourId`, its "Next"), the profile's streak prompt (`lockWithinMs`) and reminders (with their own "today" date range) use it
- `lastLockedShow(now, { tourId })` - A tour's latest show past its lock time, final or not (clock only): the leaderboard's Show view
- `currentTour(now)` - The main leaderboard's tour: an ACTIVE tour under way (a show's lock time has passed, so it stays current between show nights), else the most recent COMPLETED tour, else the earliest ACTIVE tour with a show not yet final. Tour status is set by hand on `/admin/tours`, only through `changeTourStatus()` (see Tour Status)
- `pastTours()` / `hasPastTours()` - CLOSED tours with at least one counted submission, for the history page and the leaderboard's History link
- `toClientShow()` (`src/lib/client-show.ts`) - A show (with its tour) as the browser gets it: dates as ISO strings, missing places as "", and its `status` from `showStatus()` with `isShowLocked()`. The home page and both pick pages send shows this way
- Both pick pages load the picker through `loadPicker()` (`src/app/(main)/pick/picker-data.ts`): `/pick/[showId]` for a given show, `/picks` for the current show
- `getPickerSongs(showId)` (`src/lib/picker-songs.ts`) - The songs for a show's picker, most played in recent years first (`Song.recentTimesPlayed`), then by name. Both pick pages and `/api/songs` (the home page's guest picker) use it, so never query the picker's songs anywhere else

### Played This Run (`src/lib/played-this-run.ts`)

Which songs were played earlier in a show's run (terms are defined in `CONTEXT.md`). Phish almost never repeats a song within a run, so the picker dims these and says "played this run" in place of "X shows ago". Players can still pick them, and nothing that saves picks checks this. Above the list, "Hide" takes them out for the rest of the visit; a search always looks through every song, hidden ones too.

- `earlierInRun(showId, shows)` - Pure: the shows before this one in its run. Pass every show, not just the tour's, because phish.net files one-off shows from different years under one "Not Part of a Tour" tour, and only the shows between them set those runs apart
- `loadPlayedThisRun(showId)` - Loads the run's saved setlists and returns a function that says whether a song was in one, by name (`songMatcher()`). If that fails it marks nothing, so a hint can't break the picker
- `getPickerSongs(showId)` puts the answer on each song as `playedThisRun`, for all three pickers. The guest picker passes its show as `/api/songs?showId=`

### Song Rotation (`src/lib/song-rotation.ts`)

The picker's filter above the song list: All, Rare or Bust-outs (terms are defined in `CONTEXT.md`). There's none for songs in rotation on purpose: the list starts with them, so it would look the same as All. Every slot starts on All, a search ignores the filter, and it isn't shown when no song is rare or a bust-out.

- `rotationOf()` - Whether a song is rare or a bust-out, from the "X shows ago" number its row shows. Null for neither, for a song played this run (its `gap` can be a day behind) and when we don't know when it was last played
- `songsByRotation()` - The rare songs or the bust-outs, in the picker's order, except bust-outs: those go by how recently they were played
- `showsAgo()` - The number itself (`gap` + 1). No server imports, so the picker uses it

### Invite Line (`src/lib/invitePrompt.ts`)

After a signed-in player's first save on a tour, the picker's save bar gains one quiet line ("Know someone who'd call it better?") that opens `InviteFriendsModal`. It stays until they dismiss it, save again, leave the page or the show locks, and doesn't come back on that tour:

- `claimInvitePrompt()` - Whether a save shows it. Remembered per player and tour in this browser's localStorage, so another browser can show it once more. Any save uses the tour up, including an update to picks saved before (which never shows it), and it stays hidden when localStorage is unavailable
- `carryInvitePrompt()` / `isInvitePromptCarried()` / `dropCarriedInvitePrompt()` - Saving on `/pick/[showId]` redirects to `/picks`, which mounts a new picker; this hands the line over in memory. `settleCarriedInvitePrompt()` runs as that picker opens: if it can't show the line (an earlier show is current and already locked), the line is held for the player's next new show, and updates don't use it up

### Achievements (`src/lib/achievement-awards.ts`)

An achievement is earned once and kept for good (terms are defined in `CONTEXT.md`): nothing takes one away, not even resetting the show it came from. Definitions live in `src/lib/achievements.ts`.

- `grantAchievement()` - The only way a player gets an achievement. It refreshes the achievement row from its definition, then inserts with `skipDuplicates`, so it is safe to repeat. Takes one player or many
- `earnAchievement()` - One player earning one achievement for something they just did (poll vote, notifications, Stretch the Jam). Never throws; a failure is logged, and the daily cron catches it up for achievements it has a rule for
- `PLAYER_RULES` - Which players have earned Helping Friendly Book (notifications on), Sample in a Jar (voted in a poll) and Type II (a jam of `TYPE_II_JAM_SECONDS` or more landed in Stretch the Jam); used by the daily cron
- `SHOW_PICK_RULES` - Which picks earn Perfect Opener (opener in its slot), Perfect Closer (encore in its slot) and Jackpot (Harpua, matched by song slug, played anywhere). Both paths below use these rules
- `awardShowPickAchievements(showId?)` - Awards those from one show's picks (called by `scoreShow()` whenever a submission changes) or from every show (daily cron). The metadata records the first show a player earned it at
- `awardRuleAchievements()` - Every rule-based achievement: show-pick rules on every show, `PLAYER_RULES`, then streak milestones (from each player's best streak). The daily cron's whole job; a new rule family goes in here, never in the route
- `tourPlacementAchievement()` - The achievement for a podium rank in a tour, granted by `changeTourStatus()` when an admin completes the tour (see Tour Status)

The daily cron (`/api/award-achievements`) runs `awardRuleAchievements()` whether or not a tour is active, so it backfills new achievements and catches inline awards that failed. Streak milestones are awarded only there. Manual grants (Founding Member, NYE Run, Fee-dback, tour placements) have no rule, so the cron doesn't check them.

### Hidden Game (`src/lib/jam-game.ts`)

Stretch the Jam opens from five quick taps on the hot dog on the leaderboard's podium (`HotDogSecret`, which shakes harder with each tap) or the Konami code on a keyboard. Nothing links to it, and there is no way in on a phone while no podium is showing. `EasterEgg` shows the game; anything else that should open it calls `openHiddenGame()` (`src/lib/hidden-game.ts`). A set is up to five songs: hold to lift the marker, let go to drop it, and time spent in the groove adds to the jam clock. Landing a jam banks its time and moves on to the next song; staying out of the groove too long is a trainwreck, which banks only part of that jam (`WRECK_SHARE`) and ends the set. Only a landed jam counts as the longest jam, so only a landed one earns Type II.

- `jam-game.ts` holds every rule and number (physics, the groove's shape, how fast the clock runs) and has no DOM or server imports. `StretchTheJamGame` only draws it and reads input, so tune the game in the module, where `jam-game.test.ts` checks that every groove can be played to a 20-minute jam
- Scores are jam seconds, shown as track times (`formatJamTime()`). `JamScore` keeps each player's best set and longest single jam; `/api/easter-egg/score` saves them and awards Type II
- The browser reports its own score, so the leaderboard can be faked. The route only rejects times no jam could reach (`MAX_JAM_SECONDS`)
- Donut Devotee came from Donut Catch, the hidden game before this one. Nobody can earn it now and players who did keep it

### No Test Shows

Every show is real and counts everywhere: Standings, stats, streaks, achievements, reminders. There is no test-show flag or venue-name rule, so never add one (see `docs/adr/0001-no-test-shows.md`). To try something out with a fake show, use a Vercel preview deployment, whose Neon database is its own clone of prod. E2e fixtures may still be named "Test Venue …"; the app never reads that name. Only the e2e suite's cleanup (`tests/global-setup.ts`) does, deleting those fixtures from its own database before each run, so never point the e2e suite at a database whose shows you want to keep.

### Database Schema (Prisma)

Key relationships:

- `Tour` → `Show[]` (one-to-many)
- `Show` → `Submission[]` (one-to-many)
- `Submission` → `Pick[]` (one-to-many)
- `User` → `Submission[]` (one-to-many)
- `User` → `UserAchievement[]` (many-to-many via join table)
- `Achievement` → `UserAchievement[]` (many-to-many via join table)

Important fields:

- `Show.lockTime` - When picks lock (override, else 7 PM venue timezone)
- `Show.setCount` - Number of sets (1-3); one opener pick per set
- `Show.isComplete` - Show is final (see Show State)
- `Show.lastSongAt` - When the setlist last changed; the show becomes final a while after this
- `Submission.lastSongCount` - Track song count for progressive scoring
- `Pick.openerSet` - Set an OPENER pick is for (null for encore/regular)
- `Pick.wasPlayed` - Tri-state: null (pending), true (played anywhere in the show), false (missed); see Pick View

### NextAuth v5 Setup (`src/lib/auth.ts`)

- Credentials provider with bcrypt password hashing
- JWT strategy with session callbacks
- The `(main)` layout passes its session to `Navbar`, which uses it until the browser has loaded its own, so the first HTML has the right menu. `SessionProvider` gets no initial session: it's in the root layout, and calling `auth()` there would make static pages dynamic
- Supports user impersonation for admins (stored in token; see Admin)
- Email verification required before login
- Username + email stored in session

### Admin (`src/lib/admin.ts`)

An admin is a player with `User.isAdmin` (terms are defined in `CONTEXT.md`). Impersonating someone never changes whether you're an admin, so never check `session.user.isAdmin` directly: while impersonating it is the player's flag.

- `isAdmin(session)` - Every admin check outside API routes: admin pages, the Navbar, the results pages' admin controls. No server imports, so client components use it too
- `requireAdmin()` (`src/lib/require-admin.ts`) - The first thing every route under `/api/admin/` does: returns `{ session, adminId }`, or a 401 (signed out) / 403 (not an admin) response to return as is. `adminId` is the admin's own id while impersonating, for anything sent to "you"
- Trusts the session token. Only starting an impersonation (`findImpersonationTarget()` in `src/lib/auth.ts`) re-reads `User.isAdmin` from the database
- The private viewer (`isPrivateViewer`, `src/lib/private-access.ts`) is separate and unrelated to admin rights

### Auth Rate Limiting (`src/lib/rate-limit.ts`)

Login (Credentials `authorize`), register, forgot-password, reset-password and resend-verification are rate limited with fixed windows stored in the `RateLimit` table, so limits are shared across serverless instances (never use an in-memory Map for this):

- `checkRateLimit()`/`checkRateLimits()` do one atomic `INSERT ... ON CONFLICT DO UPDATE` per key (`checkRateLimits()` runs rules in order and stops at the first exceeded one, so list the per-IP rule first); keys are `<rule>:<sha256 of email or IP>`. Limits live in `RATE_LIMITS`
- Fails open (allows the request, logs a warning) if the DB call errors
- API routes return 429 `{ error }` with `Retry-After` via `rateLimitResponse()`; login throws a `CredentialsSignin` with code `rate_limited` (`src/lib/auth-errors.ts`), which the login UI shows as "Too many sign-in attempts"
- Client IP comes from `getClientIp()` (`x-forwarded-for` first hop, then `x-real-ip`)
- `RATE_LIMIT_DISABLED=true` turns it off (ignored when `VERCEL_ENV=production`); `playwright.config.ts` sets it so the e2e suite, which logs in and registers many times from one IP, can't trip the limits
- Expired rows are deleted opportunistically (~1% of checks), no cron needed

### Analytics (`src/lib/analytics.ts`)

Product analytics go to PostHog. Page views, clicks and session recordings are automatic; the signup and pick flow sends its own events. Vercel Web Analytics is gone on purpose (it's billed per event); Speed Insights stays for page speed.

- Off unless `NEXT_PUBLIC_POSTHOG_KEY` is set. Set it only for Vercel's Production environment, so local, preview and CI traffic stays out of the data
- `track()` - The only way to send an event. Add new ones to `AnalyticsEvents` with their properties. Never throws or blocks, and posthog-js loads in its own chunk after the page, so never import it anywhere else
- `picks_progressed` - Sent each time a picker holds more songs than before in that visit, so unique people by `picked` shows where they give up. Saved picks and swaps don't count, and a restored draft counts on from what it held (without another `picks_started`)
- `invite_shared` - Sent when a player shares an invite, by `method`. For `copy` and `share_sheet` it means the share went through; for `text` and `email` only that the app was opened with the invite. `source` is where the invite was opened from: `menu`, or `picks_saved` for the picker's invite line
- Links in reminders carry `utm_source=reminder` with `utm_medium=email` or `push`, so visits they bring can be told apart. The service worker ignores the query string when it looks for a page that's already open
- `<Analytics />` (`src/components/Analytics.tsx`) - Starts analytics once the session is known and ties events to the player's id. `identifyPlayer()` does the same at signup and email verification, before there is a session, because a verify link often opens in another browser. `resetAnalytics()` runs on sign out
- Nothing is sent while an admin impersonates a player, or when the browser sends Do Not Track
- Never send an email address. Inputs are masked in recordings; put `ph-mask` on any other element that shows an email, and `ph-no-capture` around a whole block (the admin layout does this)
- `token` URL parameters (verify and reset-password links) are redacted from everything sent. A new secret in a URL needs the same

**Meta Pixel (`src/lib/meta-pixel.ts`)** - Tells Meta what people do after seeing an ad, for ad results and for showing ads to past visitors:

- Off unless `NEXT_PUBLIC_META_PIXEL_ID` is set. Set it only for Vercel's Production environment
- Only `analytics.ts` calls it. `track()` passes on the events in `PIXEL_EVENTS` by name, without their properties: `picks_started` (`PicksStarted`), `picks_saved` (`PicksSaved`) and `signed_up` (`CompleteRegistration`). `<Analytics />` sends a page view per page
- Never send it an email, name or player id, and keep `autoConfig` and `disablePushState` as they are, or it sends clicks, page details and page views by itself. Automatic advanced matching, which reads emails from forms, has to stay off in Meta's Events Manager
- Sends nothing while impersonating, with Do Not Track or Global Privacy Control on, before the session is known, or while the page's address or referrer holds a `token` or a player's name (`/user/[username]`), since it sends both unredacted. A new page with a name in its address needs the same

### Inbound Email (`src/lib/inbound-email.ts`)

Mail to `@fantasyphish.com` reaches `/api/inbound-email` through Resend's webhook, which forwards it to `FORWARD_TO_EMAIL` with replies going to the person who wrote:

- `suspectedSpamReason()` - Suspected spam is mail that failed Amazon's spam check (`x-ses-spam-verdict`, set by Resend's mail receiver) or whose To and Cc headers don't name our domain. Mail from a player's address is never suspected, and neither is mail that can't be checked
- Suspected spam is always forwarded, never dropped, so a wrong guess can't lose a real email. `suspectedSpamMessage()` prefixes the subject with `[Suspected spam]`, which the owner's Gmail filter matches, so don't reword it. It's plain text without web links, images or attachments, because it goes out from the domain that sends our verification emails
- Suspected spam without a plain text part is read from its HTML, cut at `MAX_HTML_LENGTH` (base64 data such as inline images doesn't count) so that deeply nested tags can't make the route time out. The forwarded text says when that happened

### Cron Jobs (vercel.json)

Every cron is an entry in `CRON_JOBS` (`src/lib/cron.ts`): its path, log prefix, Sentry monitor, whether it `needsActiveTour` (required), and optionally `onlyAtLocalHour`. Its route file is one line, `cronRoute(CRON_JOBS.<job>, <library call>)`, exported as GET (Vercel sends GET) and POST (manual triggers); a route holds no logic of its own, and the job lives in the module that owns its concept. Keep one route file per cron rather than one dynamic route (see `docs/adr/0002-one-route-file-per-cron.md`). `cronRoute()` owns everything around the job:

- Requires `Authorization: Bearer <CRON_SECRET>` and rejects every request while `CRON_SECRET` is unset. Vercel sends this header on cron invocations automatically; never trust the `User-Agent` header. Unauthorized requests never run the job or check in
- Inside the job's Sentry cron monitor, skips the run (a healthy check-in) when it isn't `onlyAtLocalHour`, then when `needsActiveTour` and no tour is active, and otherwise runs the job. Runs outside production (`isProduction()`) skip the monitor, since Vercel only schedules crons there
- Responds 200 `{ success: true, duration, ...summary }` with the job's summary, 200 `{ skipped: true, reason, duration }`, or 500 `{ success: false, error, duration }` when anything throws (a failed check-in). Jobs never build a response or catch their own failures
- A database connection error that survives `withRetry()` is a failed run, the active-tour check included. Never turn it into a skip: a skip checks in healthy, so a database outage mid-show would never alert. Score's monitor already tolerates one flaky run (`failureIssueThreshold: 2`)

When you add or reschedule a cron in `vercel.json`, update `CRON_JOBS` to match. A unit test (`src/lib/cron.test.ts`) checks every path and schedule against `vercel.json`, and that each route runs its own job under its own monitor:

1. **Scoring** (`/api/score`) - Every 10 minutes
   - Only runs while a tour is active
   - Progressive scoring with fresh setlist data (`scoreLockedShows()`)
   - Awards achievements inline

2. **Tour Sync** (`/api/sync-tours`) - Daily at 6 AM UTC
   - Runs whether or not a tour is active, so the next tour shows up as upcoming between tours
   - Syncs current year + next year shows (`syncCurrentAndNextYear()`, which the `/admin/tours` "Sync from phish.net" button also runs)
   - Creates/updates tours and shows
   - **Never updates shows with `isComplete = true`** (preserves setlists)
   - Sets timezone and calculates lockTime
   - Fully idempotent

3. **Song Stats Sync** (`/api/sync-song-stats`) - Daily at 7 AM UTC
   - Only runs while a tour is active
   - Updates `timesPlayed`, `gap`, `lastPlayed` for all songs (`syncSongStats()`, `src/lib/song-stats.ts`)
   - Then recounts `recentTimesPlayed`: the shows each song was played at in the last 5 calendar years, from phish.net's setlists. All or nothing, so a failed fetch fails the run and leaves the old counts
   - Songs are matched by slug, so one whose slug phish.net changed or dropped is never updated again. The sync clears its `gap`, and the picker shows no count for a song without one
   - A song that fails to save is skipped, but the run fails if none saved or the database can't be reached
   - `syncStatsAfterShow()` runs the same sync sooner: for 24 hours after a final show's last song, each scoring run checks whether any of its songs still lack its date as `lastPlayed`, and syncs once phish.net has counted the show for one of them. Until then it saves nothing and logs how long phish.net is taking. The daily run is the backup
   - Powers the "X shows ago" UI feature and the picker's song order (`getPickerSongs()`)

4. **Award Achievements** (`/api/award-achievements`) - Daily at 8 AM UTC
   - Awards every rule-based achievement a player has earned but doesn't have yet (`awardRuleAchievements()`, see Achievements)
   - Runs whether or not a tour is active
   - Fully idempotent

5. **Send Reminders** (`/api/send-reminders`) - Daily at 18:00 and 19:00 UTC
   - Only runs while a tour is active
   - Show-day pick reminders by email and push (`sendPickReminders()`, `src/lib/reminders.ts`)
   - Scheduled at both hours because Vercel schedules are fixed UTC; `onlyAtLocalHour` lets only the run at noon Mountain send, so it follows daylight saving time

### Route Structure

```
src/app/
├── (auth)/              # Unauthenticated pages (login, register, verify)
├── (main)/              # Main app pages (pick, results, leaderboard); each decides who may open it
│   ├── picks/           # The current show's picker (see Schedule)
│   ├── pick/[showId]/   # Song picker for one show (see Show Lock)
│   ├── results/         # A player's results across their shows
│   ├── results_detail/[showId]/ # One show's results, open to everyone (see Show Results)
│   ├── leaderboard/     # Tour leaderboards
│   └── profile/         # User profile with achievements
├── api/
│   ├── auth/            # Registration, verification, NextAuth
│   ├── score            # Progressive scoring cron
│   ├── sync-tours       # Tour/show sync cron
│   ├── sync-song-stats  # Song stats sync cron
│   ├── award-achievements # Achievement backup cron
│   ├── send-reminders   # Show-day pick reminders cron
│   ├── picks            # Submit/fetch picks
│   ├── results/[showId] # Show results for anyone (see Show Results)
│   ├── songs            # All songs with stats
│   ├── leaderboard      # Tour leaderboard
│   └── admin/           # Admin endpoints (reset-show, rescore-show, impersonate, set-show-set-count, tour-status, sync-tours)
└── page.tsx             # Public landing page
```

### Path Aliases

Use `@/*` for all src/ imports:

```typescript
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { scoreSubmission } from "@/lib/scoring"
```

### Code Style (from AGENTS.md)

- **TypeScript:** Strict mode, explicit types for function params/returns
- **Formatting:** 2-space indent, double quotes, no semicolons
- **Components:** Functional components, "use client" for client components
- **Naming:** camelCase (functions/vars), PascalCase (components/types), SCREAMING_SNAKE (enums)
- **Error handling:** API routes return `NextResponse.json({ error }, { status })`
- **Validation:** Zod schemas for API request validation

### Database Retry Logic (`src/lib/db-retry.ts`)

All Prisma operations in cron jobs should use `withRetry()`:

```typescript
await withRetry(
  async () => prisma.show.findMany({ ... }),
  { operationName: "find shows to score" }
)
```

Retries only connection errors (`isConnectionError()`, the one list of them), 3 attempts with a fixed delay. An error that survives the retries is a real failure: don't catch connection errors anywhere else to treat them differently.

### Critical Implementation Notes

1. **Never update completed shows in sync-tours**
   - Check `isComplete = true` before updating show data
   - Preserves setlist data from scoring

2. **Use noCache during progressive scoring**
   - `getSetlist(showDate, { noCache: true })`
   - Ensures fresh data during shows

3. **Shows become final only after a quiet period**
   - `lastSongAt` resets whenever the setlist changes
   - 60 minutes after the last song with an encore, 3 hours without one
   - Only `scoreShow()` sets `isComplete`

4. **Achievements go through `grantAchievement()`**
   - Show-pick achievements are awarded as each show is scored, by the same `SHOW_PICK_RULES` the daily cron uses
   - Never write `UserAchievement` rows directly

5. **Cron jobs only run when tours are active**
   - Each `CRON_JOBS` entry declares `needsActiveTour`, and `cronRoute()` skips the run when it's true and no tour is ACTIVE
   - Reduces API calls when Phish is on break
   - Except `/api/award-achievements`, which only reads the database and runs every day so it can backfill new achievements between tours
   - And `/api/sync-tours`, which runs every day so the next tour arrives as upcoming for an admin to activate

6. **Timezone handling for show dates**
   - Always use `showDate.toISOString().split("T")[0]` for API calls
   - Prevents timezone conversion issues

7. **Song name normalization**
   - Match picks to setlist songs through `matchPick()`/`isSameSong()` (`src/lib/setlist-matching.ts`), which use `normalizeSongName()`
   - Handles punctuation, spacing, case differences
   - A rule about one catalog song in a database query (e.g. Jackpot's Harpua) matches `Song.slug` instead, which comes from phish.net and never varies

8. **Test parallelization**
   - CI runs e2e spec files across 4 workers (`workers: process.env.CI ? 4 : 1` in `playwright.config.ts`); local runs stay single-worker for simpler debugging output
   - `fullyParallel` stays `false`: tests within one file still run in declaration order, only different files can land on different workers
   - All e2e tests in a CI run share one ephemeral Neon branch, so every spec file must generate its own unique usernames/emails/showDates instead of reusing fixed literals - use `uniqueUsername()` from `tests/e2e/helpers/fixtures.ts`, and check the reserved-dates note atop `tests/e2e/shows.spec.ts` before hardcoding a showDate elsewhere
   - `next dev` compiles each route on its first request, so `tests/global-setup.ts` requests rarely hit routes and logs in once before any worker starts. Otherwise the first tests spend their assertion timeouts waiting on compiles. Add a route there if its first test is flaky on CI, rather than raising that test's timeout
   - Only one test (the real registration email send, gated by `SKIP_EMAIL_SEND`) hits the real Resend API, so worker count doesn't affect Resend rate limits

9. **Schema changes go through migrations, not `db:push`**
   - Run `npm run db:migrate` locally to generate a migration file under `prisma/migrations/`, commit it with your PR
   - The `build` script runs `prisma migrate deploy` before `next build`, so Vercel applies pending migrations automatically on every deploy — no manual `db:push` against prod needed
   - `db:push` is fine for quick local prototyping, but any change that merges to `main` needs a real migration file
   - **New databases need a one-time baseline before `migrate deploy` will work.** Any database whose schema was created outside of Prisma migrations (e.g. via `db:push`, or a Neon branch cloned from one) already has the tables but no `_prisma_migrations` history, so `prisma migrate deploy` fails with `P3005: The database schema is not empty`. Fix it once with `prisma migrate resolve --applied <migration_name>` against that database's **direct** (non-pooled) URL. (Vercel/Neon per-git-branch preview databases are cloned from prod, so they inherit prod's `_prisma_migrations` history and don't need this.)
   - **Preview deploys migrate their own preview database, never prod.** On Vercel, `src/lib/migration-url.ts` targets the deployment's `DATABASE_URL` (the per-branch Neon database the app reads) with `-pooler` stripped from the host, not the project-wide `DIRECT_URL` (which points at prod). If a preview's `DATABASE_URL` resolves to the same host as `DIRECT_URL`, the build skips migrations instead of applying unmerged ones to prod. Off Vercel (local, CI) `DIRECT_URL` is still preferred
   - **CI PR builds never migrate the shared Neon `test` branch.** Every workflow that runs `npm run build` against `TEST_DATABASE_URL` (`e2e-tests.yml`'s `lint-typecheck-build`, `bundle-analysis.yml`) sets `MIGRATIONS_DISABLED=true` on pull requests, so only pushes to main migrate `test`. Every e2e run's ephemeral branch is cloned from `test`, so an unmerged PR's migration there breaks every other branch's e2e run. The e2e `test` job still applies each PR's migrations to its own ephemeral branch. `MIGRATIONS_DISABLED` is ignored on Vercel; any new workflow that builds against `TEST_DATABASE_URL` on PRs must set it too

## Environment Variables

Required for development:

- `DATABASE_URL` - Postgres connection string
- `DIRECT_URL` - Direct Postgres connection (Vercel Postgres)
- `AUTH_SECRET` - NextAuth secret
- `NEXTAUTH_URL` - App URL (http://localhost:3000)
- `PHISHNET_API_KEY` - phish.net API key
- `RESEND_API_KEY` - Email service API key
- `RESEND_WEBHOOK_SECRET` - Verifies inbound email webhooks; production refuses them all while it's unset (optional elsewhere)
- `NEXT_PUBLIC_APP_URL` - Public app URL
- `CRON_SECRET` - Cron job authentication (required to call any cron endpoint, including locally)
- `NEXT_PUBLIC_POSTHOG_KEY` - PostHog project API key; set only in Vercel's Production environment (optional, analytics are off without it). `NEXT_PUBLIC_POSTHOG_HOST` overrides the US host for an EU project. Both are built into the client, so a change needs a redeploy
- `NEXT_PUBLIC_META_PIXEL_ID` - Meta Pixel ID; set only in Vercel's Production environment (optional, the pixel is off without it). Built into the client, so a change needs a redeploy
- `PRIVATE_VIEWER_EMAIL` - Email of the sole account allowed to view owner-only pages (e.g. `/submissions`); no hardcoded fallback, so this must be set in every environment where those pages should work

## Common Pitfalls

1. **Timezone issues:** Always extract show dates as UTC to avoid conversion
2. **Completed shows:** Never update shows with `isComplete = true` in sync
3. **Caching:** Use `noCache: true` when fetching setlists during scoring
4. **Song matching:** Always normalize song names before comparison (or match a catalog song by `Song.slug` in a query)
5. **Achievement idempotency:** Award only through `grantAchievement()`/`earnAchievement()`, which skip players who already have it
6. **Database retries:** Wrap all cron job Prisma calls in `withRetry()`
7. **Finalizing:** Only `scoreShow()` makes a show final, so every pick is settled and every submission scored
8. **Active tours check:** Declare `needsActiveTour` on a cron's `CRON_JOBS` entry instead of checking for active tours in its job (see note 5)
9. **Manual Prisma migrate commands need the direct (non-pooled) connection string:** Running `prisma migrate resolve` or `migrate deploy` by hand against a Neon branch's pooled URL can leave an idle backend holding Prisma's advisory lock forever, since pgbouncer's transaction-pooling mode doesn't release session-level locks cleanly — this hangs every future migration on that database until the stuck backend is found (`pg_locks` joined to `pg_stat_activity` where `locktype = 'advisory'`) and terminated with `pg_terminate_backend()`. Always use the direct URL (`neonctl connection-string <branch>`, no `--pooled`) for these commands
10. **Unsaved picks live in this browser only** (`src/lib/pickDraft.ts`), a guest's included. The first picker a player opens after signing in takes over the guest draft for that show, unless they already have saved picks for it, which are never replaced. A guest draft isn't tied to a person, so on a shared browser it goes to whoever signs in next. Nothing on the sign-up path may clear localStorage, and a verification link opened in another browser won't have the draft. Reloading still loses anything else half done on the page, so keep `reloadOnOnline={false}` on `SerwistProvider` (`src/components/Providers.tsx`); its default reloads the page whenever a phone's connection comes back

## Agent skills

### Issue tracker

Issues live in GitHub Issues for CaseyKelly/fantasyphish, managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: the root `CONTEXT.md` glossary plus the decisions in `docs/adr/`. See `docs/agents/domain.md`.
