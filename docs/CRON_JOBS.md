# Cron Jobs Configuration

This document describes the automated cron jobs that keep FantasyPhish's data up-to-date.

## Overview

FantasyPhish uses five Vercel cron jobs to automate scoring, tour synchronization, song statistics, achievements and pick reminders:

1. **Scoring Cron** - Runs every 10 minutes to score shows progressively
2. **Tour Sync Cron** - Runs daily at 6 AM UTC to sync tour and show data
3. **Song Stats Sync Cron** - Runs daily at 7 AM UTC (midnight MT) to sync song gap data and recent play counts
4. **Award Achievements Cron** - Runs daily at 8 AM UTC to award rule-based achievements earned but not yet given, including new ones
5. **Send Reminders Cron** - Runs at noon Mountain to send show-day pick reminders

## Configuration

The schedules live in `vercel.json`:

```json
{
  "crons": [
    { "path": "/api/score", "schedule": "*/10 * * * *" },
    { "path": "/api/sync-tours", "schedule": "0 6 * * *" },
    { "path": "/api/sync-song-stats", "schedule": "0 7 * * *" },
    { "path": "/api/award-achievements", "schedule": "0 8 * * *" },
    { "path": "/api/send-reminders", "schedule": "0 18 * * *" },
    { "path": "/api/send-reminders", "schedule": "0 19 * * *" }
  ]
}
```

Everything else about each cron is its entry in `CRON_JOBS` (`src/lib/cron.ts`): its Sentry monitor (whose schedule must match `vercel.json`; a unit test checks), its log prefix, whether it only runs while a tour is active (`needsActiveTour`), and for send-reminders the local hour it sends at (`onlyAtLocalHour`).

## How Every Cron Runs

Each route file is one line: `cronRoute(CRON_JOBS.<job>, <library call>)`, served on both GET (Vercel) and POST (manual triggers). `cronRoute()` authorizes the request, then, inside the job's Sentry cron monitor:

1. Skips the run if it isn't the job's `onlyAtLocalHour`
2. Skips the run if the job `needsActiveTour` and no tour is active
3. Otherwise runs the job

It responds with one of:

```json
{ "success": true, "duration": "1234ms", "...": "the job's summary" }
{ "skipped": true, "reason": "No active tours", "duration": "12ms" }
{ "success": false, "error": "Error message here", "duration": "1234ms" }
```

A skip is a 200 and a healthy check-in. Anything the job throws, including a database connection error that survives `withRetry()`, is a 500 and a failed check-in.

## Security

Every endpoint requires authentication via the `CRON_SECRET` environment variable, and rejects every request while it's unset:

```bash
Authorization: Bearer <CRON_SECRET>
```

**Setup:**

1. Set `CRON_SECRET` in Vercel: Settings → Environment Variables
2. Use a secure random string (e.g., 64 hex characters)
3. Add to all environments (Production, Preview, Development)

## 1. Scoring Cron (`/api/score`)

### Schedule

- **Frequency:** Every 10 minutes
- **Pattern:** `*/10 * * * *`
- **Runs:** 144 times per day

### What It Does

1. Finds all shows that are:
   - Past their lock time (lockTime <= now)
   - Not final (isComplete = false)
   - Not 24 hours past lock with still no setlist (those are listed on `/admin/complete-shows` instead)

2. For each show:
   - Fetches current setlist from Phish.net API
   - Compares with previous song count
   - Updates scores if new songs detected
   - Records `lastSongAt` whenever the setlist's songs change
   - Makes the show final once it has gone long enough without a new song (below)

3. Logs every step for troubleshooting

### When a Show Becomes Final

Rules live in `src/lib/show-state.ts`:

- **With an encore:** final 60 minutes after the last song
- **Without an encore:** final 3 hours after the last song (a show that ends without an encore still finishes)
- **Timer reset:** any change to the setlist (another encore song, a late correction) restarts the wait
- **Progressive scoring:** scores keep updating until the show is final
- **Admin:** "Finalize" on `/admin/complete-shows` makes a show final right away, and "Rescore" there scores a final show again after phish.net corrects its setlist

Becoming final settles every pick and marks every submission scored. This ensures that multi-song encores and late additions are captured before scores are final.

### Response Example

One entry per show checked, straight from `scoreShow()` (`src/lib/show-scoring.ts`). A show phish.net has no setlist for yet comes back as `no_setlist` and nothing is written.

```json
{
  "success": true,
  "duration": "1195ms",
  "showsProcessed": 2,
  "results": [
    {
      "showId": "abc123",
      "showDate": "2025-12-31",
      "status": "live",
      "songCount": 12,
      "submissionsProcessed": 8,
      "submissionsUpdated": 5,
      "setlist": {
        "setOpeners": { "1": "Tweezer" },
        "encoreSongs": [],
        "allSongs": ["..."]
      }
    },
    { "showId": "def456", "showDate": "2026-01-01", "status": "no_setlist" }
  ]
}
```

### Logging

The cron outputs detailed logs to help troubleshoot issues:

```
[Score:POST] Cron job started at 2025-12-31T03:00:00.000Z
[Score:POST] Found 2 show(s) to check
[Score:POST] Processing show 2025-12-31 (Madison Square Garden, New York)
[Score:POST]   ✓ Fetched setlist with 12 song(s)
[Score:POST]   Openers: Set 1: Tweezer
[Score:POST]   Encore: N/A
[Score:POST]   ⏱️  Final in 172m if no more songs (no encore yet)
[Score:POST]   ✓ Updated submission abc123: 10 → 12 songs, 8 points
[Score:POST]   ✓ Processed 8 submission(s) (5 updated)
[Score:POST] ✓ Complete in 1195ms
[Score:POST] Summary: 1 live, 0 final
```

### Manual Testing

```bash
curl -X POST http://localhost:3000/api/score \
  -H "Authorization: Bearer YOUR_CRON_SECRET"
```

## 2. Tour Sync Cron (`/api/sync-tours`)

### Schedule

- **Frequency:** Daily at 6 AM UTC
- **Pattern:** `0 6 * * *`
- **Runs:** Once per day (1 AM EST / 11 PM PST)

### What It Does

1. Fetches shows from Phish.net API for:
   - Current year
   - Next year

2. For each show:
   - Creates or updates tour information (only if data changed)
   - Sets venue timezone based on state/province
   - Calculates 7 PM lock time in venue timezone
   - Updates show details (venue, city, etc.)
   - **Skips updating shows that have already been scored (isComplete = true)** to preserve setlist data

3. Ensures New Year's Eve shows are ready before the year rolls over

### Idempotency

The sync-tours cron is fully idempotent:

- Tours are only updated if name or dates have changed
- Shows are only updated if venue, location, or timezone data has changed
- Shows that have already been scored (isComplete = true) are never updated
- Detailed logging shows which records were created, updated, or skipped

### Response Example

```json
{
  "success": true,
  "duration": "5030ms",
  "years": [
    {
      "year": 2025,
      "tours": 6,
      "shows": 48,
      "toursCreated": 0,
      "toursUpdated": 1,
      "showsCreated": 2,
      "showsUpdated": 3,
      "showsSkipped": 38,
      "showsSkippedComplete": 5
    },
    {
      "year": 2026,
      "tours": 2,
      "shows": 13,
      "toursCreated": 0,
      "toursUpdated": 0,
      "showsCreated": 0,
      "showsUpdated": 0,
      "showsSkipped": 13,
      "showsSkippedComplete": 0
    }
  ],
  "totalTours": 8,
  "totalShows": 61,
  "totalToursCreated": 0,
  "totalToursUpdated": 1,
  "totalShowsCreated": 2,
  "totalShowsUpdated": 3,
  "totalShowsSkipped": 51,
  "totalShowsSkippedComplete": 5
}
```

### Logging

```
[Sync Tours] Cron job started at 2025-12-31T06:00:00.000Z
[Sync Tours] Syncing years: 2025, 2026
[Sync Tours] Starting sync for year 2025
[Sync Tours] Fetching shows for year 2025...
[Sync Tours] Fetched 111 total shows
[Sync Tours] Filtered to 48 Phish shows
[Sync Tours] Found 6 tours
[Sync Tours]   → Skipped tour (unchanged): 2025 Spring Tour
[Sync Tours]   ✓ Updated tour: 2025 Summer Tour
[Sync Tours]   → Skipped tour (unchanged): 2025 Fall Tour
[Sync Tours] Year 2025 summary: 0 tours created, 1 tours updated, 2 shows created, 3 shows updated, 38 shows skipped (unchanged), 5 shows skipped (already scored)
[Sync Tours] Starting sync for year 2026
[Sync Tours] Fetching shows for year 2026...
[Sync Tours] Fetched 13 total shows
[Sync Tours] Filtered to 13 Phish shows
[Sync Tours] Found 2 tours
[Sync Tours]   → Skipped tour (unchanged): 2026 Mexico
[Sync Tours]   → Skipped tour (unchanged): 2026 Sphere
[Sync Tours] Year 2026 summary: 0 tours created, 0 tours updated, 0 shows created, 0 shows updated, 13 shows skipped (unchanged), 0 shows skipped (already scored)
[Sync Tours] ✓ Sync complete in 5030ms
[Sync Tours] Summary: 61 shows across 8 tours (2 created, 3 updated, 51 skipped unchanged, 5 skipped already scored)
```

### Manual Testing

```bash
# Test API endpoint
curl -X POST http://localhost:3000/api/sync-tours \
  -H "Authorization: Bearer YOUR_CRON_SECRET"

# Test standalone script (syncs current + next year)
npx tsx scripts/sync-tours.ts

# Test standalone script (specific year)
npx tsx scripts/sync-tours.ts 2024
```

## 3. Song Stats Sync Cron (`/api/sync-song-stats`)

### Schedule

- **Frequency:** Daily at 7 AM UTC
- **Pattern:** `0 7 * * *`
- **Runs:** Once per day (midnight MT / 2 AM EST / 11 PM PST)

### What It Does

1. Fetches all songs from Phish.net API `/v5/songs`

2. For each song:
   - Updates `timesPlayed` (total performances)
   - Updates `gap` (shows since last played)
   - Updates `lastPlayed` (date of last performance)
   - Skips a song that fails to save. The run fails if none saved or the database can't be reached
   - Then clears the `gap` of every song phish.net no longer lists (its slug changed, or it was dropped), so the picker doesn't show a count that stopped updating

3. Recounts `recentTimesPlayed`, the shows each song was played at in the last 5 calendar years:
   - Fetches each year's setlists from `/v5/setlists/showyear/{year}`
   - Saves every count in one transaction. If any year can't be fetched the run fails and the old counts stay

4. Enables the "played X shows ago" display and the most-played-first order in the song picker

### Response Example

```json
{
  "success": true,
  "updated": 857,
  "errors": 0,
  "total": 857,
  "recentlyPlayed": 402,
  "duration": "3245ms"
}
```

### Logging

```
[Sync Song Stats] Cron job started at 2025-12-29T07:00:00.000Z
[Sync Song Stats] Fetching songs from phish.net API...
[Sync Song Stats] Fetched 857 songs from phish.net
[Sync Song Stats] ✓ Sync complete: 857 updated, 0 errors
[Sync Song Stats] ✓ Recent plays counted for 402 songs
[Sync Song Stats] ✓ Complete in 3245ms
```

### Manual Testing

```bash
# Test API endpoint
curl -X POST http://localhost:3000/api/sync-song-stats \
  -H "Authorization: Bearer YOUR_CRON_SECRET"

# Run the same job from a script
npx tsx scripts/sync-song-stats.ts
```

## 4. Award Achievements Cron (`/api/award-achievements`)

### Schedule

- **Frequency:** Daily at 8 AM UTC
- **Pattern:** `0 8 * * *`
- **Runs:** Once per day (3 AM EST / 12 AM PST)

### What It Does

A daily safety net: `awardRuleAchievements()` awards every rule-based achievement a player has earned but doesn't have yet. It runs whether or not a tour is active, so it also backfills any newly added one. Manual grants (Founding Member, NYE Run, Fee-dback, tour placements) have no rule, so it doesn't check them. Show-pick achievements are also awarded as each show is scored (see `src/lib/achievement-awards.ts`).

1. **Perfect Opener, Perfect Closer and Jackpot**: `awardShowPickAchievements()` checks every show's picks against `SHOW_PICK_RULES`, the same rules scoring uses. The metadata records the first show the player earned it at (`showDate`, `venue`, `songName`).
2. **Helping Friendly Book**, **Sample in a Jar** and **Donut Devotee**: `PLAYER_RULES` (notifications turned on; voted in a poll; best Donut Catch score of 20 or more).
3. **Streak milestones**: from each player's best streak.

Every award goes through `grantAchievement()`, which skips players who already have the achievement, so the cron is safe to run any number of times.

### Response Example

```json
{
  "success": true,
  "duration": "1234ms",
  "results": [
    { "achievement": "Perfect Opener", "awarded": 5, "skipped": 142 },
    { "achievement": "Perfect Closer", "awarded": 3, "skipped": 98 },
    { "achievement": "Jackpot", "awarded": 0, "skipped": 4 }
  ]
}
```

`results` continues with Helping Friendly Book, Sample in a Jar, Donut Devotee and the four streak milestones.

### Logging

```
[AwardAchievements:POST] Cron job started at 2025-12-31T08:00:00.000Z
[Achievements] Perfect Opener: awarded 5, skipped 142 already earned
[Achievements] Perfect Closer: awarded 3, skipped 98 already earned
[Achievements] Jackpot: awarded 0, skipped 4 already earned
...
[AwardAchievements:POST] ✓ Complete in 1234ms
```

### Manual Testing

```bash
# Test API endpoint
curl -X POST http://localhost:3000/api/award-achievements \
  -H "Authorization: Bearer YOUR_CRON_SECRET"

# Or just trigger via GET (Vercel cron style)
curl http://localhost:3000/api/award-achievements \
  -H "Authorization: Bearer YOUR_CRON_SECRET"
```

## 5. Send Reminders Cron (`/api/send-reminders`)

### Schedule

- **Frequency:** Daily at noon Mountain time
- **Pattern:** `0 18 * * *` and `0 19 * * *`
- **Runs:** Both hours, because Vercel schedules are fixed UTC and noon Mountain is 18:00 UTC in daylight time and 19:00 UTC in standard time. `onlyAtLocalHour` skips whichever run isn't at noon in Denver, as a healthy check-in.

### What It Does

Only while a tour is active, `sendPickReminders()` (`src/lib/reminders.ts`) emails and pushes a reminder to every opted-in player who hasn't made picks yet for today's show(s).

### Logging

```
[Send Reminders] Cron job started at 2025-07-04T18:00:00.000Z
[Reminders] 12 eligible users — email: 10 sent/0 failed, push: 4 notifications sent/0 failed
[Send Reminders] ✓ Complete in 2345ms
```

## Monitoring

### Success Indicators

**Scoring Cron:**

- `success: true` in response
- Shows being processed
- Scores updating as songs are added
- Shows becoming final after the wait since their last song

**Tour Sync Cron:**

- `success: true` in response
- Both years synced successfully
- Show counts match expected tours
- Timezones set correctly for US/Canada shows

**Song Stats Sync Cron:**

- `success: true` in response
- Majority of songs updated successfully
- Gap data available in song picker
- Error count is low (songs not in DB yet)

### Error Scenarios

Every cron returns a 500 with this body when its job fails:

```json
{
  "success": false,
  "error": "Error message here",
  "duration": "1234ms"
}
```

Common errors:

- **401 Unauthorized**: CRON_SECRET missing or incorrect
- **API errors**: Phish.net API down or rate limited
- **Database errors**: Connection issues or schema problems

### Viewing Logs in Vercel

1. Go to your project dashboard
2. Click **Deployments** → Select deployment
3. Click **Functions** tab
4. Find `/api/score` or `/api/sync-tours`
5. View execution logs with timestamps

## Timezone Reference

Shows lock at **7 PM in the venue's timezone** unless an admin sets an override. Examples:

| Show Location   | Timezone                      | Lock Time (UTC) |
| --------------- | ----------------------------- | --------------- |
| New York, NY    | America/New_York (EST/EDT)    | 00:00 / 23:00   |
| Chicago, IL     | America/Chicago (CST/CDT)     | 01:00 / 00:00   |
| Denver, CO      | America/Denver (MST/MDT)      | 02:00 / 01:00   |
| Los Angeles, CA | America/Los_Angeles (PST/PDT) | 03:00 / 02:00   |
| Cancun, Mexico  | America/New_York\*            | 00:00           |

\*Defaults to Eastern time when state is unknown

## Troubleshooting

### Scoring Not Running

1. Check CRON_SECRET is set in Vercel
2. Verify the show's `lockTime` has passed (scoring only picks up shows past their lock time)
3. Check if show has submissions
4. Review logs for API errors

### Tours Not Syncing

1. Verify PHISHNET_API_KEY is set
2. Check Phish.net API status
3. Review logs for specific error messages
4. Try manual sync: `npx tsx scripts/sync-tours.ts`

### Song Stats Not Updating

1. Verify PHISHNET_API_KEY is set
2. Check if songs exist in database (run seed script first)
3. Review logs for API errors
4. Try manual sync: `npx tsx scripts/sync-song-stats.ts`

### Gap Info Not Showing in UI

1. Ensure song stats sync has run at least once
2. Check that gap field is not null in database. It's null on purpose for a song phish.net no longer lists, and a song played earlier in the show's run says "played this run" instead
3. Verify /api/songs includes gap and lastPlayed fields
4. Clear browser cache and reload

### Shows Not Locking at 7 PM

1. Check whether the show has a manual override on `/admin/shows` (it replaces 7 PM)
2. Check the show's stored `lockTime` and `timezone`
3. Check if sync-tours cron has run (it recalculates `lockTime` for incomplete phish.net tour shows)
4. Otherwise set the lock time on `/admin/shows`; changing `timezone` alone doesn't move a stored `lockTime`

### No Logs Appearing

1. Ensure you're checking the correct environment (Production vs Preview)
2. Wait 5 minutes for scoring cron to run
3. Check if deployment is successful
4. Verify cron configuration in vercel.json

## Development

### Local Testing

Both endpoints work locally with the dev server:

```bash
# Start dev server
npm run dev

# Test scoring (in another terminal)
curl -X POST http://localhost:3000/api/score \
  -H "Authorization: Bearer YOUR_CRON_SECRET"

# Test sync
curl -X POST http://localhost:3000/api/sync-tours \
  -H "Authorization: Bearer YOUR_CRON_SECRET"
```

### Adding More Logging

To add custom logging, use the `[Score]` or `[Sync Tours]` prefix:

```typescript
console.log(`[Score] Custom message here`)
console.error(`[Score] ✗ Error message here`)
```

### Changing Cron Schedules

Edit `vercel.json`, update the job's monitor schedule in `CRON_JOBS` (`src/lib/cron.ts`) to match, and redeploy:

```json
{
  "crons": [
    {
      "path": "/api/score",
      "schedule": "*/10 * * * *" // Every 10 minutes instead of 5
    }
  ]
}
```

Cron syntax: `* * * * *` = minute hour day month weekday

## Cost Considerations

**Vercel Cron Jobs are free** for most use cases:

- Included in all plans (Hobby, Pro, Enterprise)
- No separate billing for cron executions
- Billed as regular function invocations

**Estimated Usage:**

- Scoring: 144 invocations/day × ~1s each = ~2.5 minutes/day
- Tour Sync: 1 invocation/day × ~5s each = ~5 seconds/day
- **Total:** ~2.5 minutes/day of function execution time

This is well within Vercel's free tier limits.
