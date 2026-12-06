# Shows are never fake

Every show in the database is a real Phish show and counts everywhere: Standings, player stats, streaks, achievements, reminders, the sitemap. There is no test-show flag and no venue-name rule.

Test shows were an early way to check scoring in production. By late 2026 there were three conflicting definitions of one (venue or city containing "test" in any case; venue containing "Test Venue"; the bare literal in a few places), and several places applied none, so test shows leaked into profile stats, reminders and the leaderboard's next show. Production held no test shows, so we removed the concept rather than giving it one owner (a `Show.isTest` column was the other option).

To try something out with a fake show, use a Vercel preview deployment: its Neon database is a clone of prod that real players never see. E2e fixtures still name their shows "Test Venue …". The app never reads that name; the only thing that does is the e2e suite's own cleanup (`tests/global-setup.ts`), which deletes shows with "test" in the venue or city from the database the suite runs against before each run, so fixtures with fixed dates can be created again on a local rerun (`Show.showDate` is unique).

## Consequences

- A fake show created in production would count like any other. Don't create one there.
- E2e specs share one ephemeral database across parallel workers and their fixture shows are no longer hidden from each other's global views (next show, upcoming shows). A spec that asserts on a global view must create data that wins regardless of other specs' fixtures. `submissions.spec.ts` undercuts the earliest incomplete show, which still leaves a small race if another worker inserts an earlier one before the page loads.
