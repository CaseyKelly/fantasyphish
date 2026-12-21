# Scoring System Guide

## 🎯 How It Works

### Timezone-Aware Locking

- Lock time is the admin override if set, otherwise **7 PM in the venue's timezone**
- Picks also lock as soon as the setlist starts, if that's earlier; scoring still waits for the lock time
- Lock time is stored when tour sync creates or updates a show, or when an admin sets or clears an override

### Progressive Scoring

- Cron job runs **every 10 minutes**
- Fetches setlist from Phish.net API
- Updates scores as new songs are added
- Makes the show final 60 minutes after its last song once there's an encore,
  or 3 hours after it without one

### Point System

- **Set opener**: 3 points each, one pick per set (must be the first song of
  the set it was picked for)
- **Encore**: 3 points (must be in an encore; a second or third encore counts)
- **Opener/encore played elsewhere**: an opener or encore pick that misses its
  slot but is played anywhere in the show earns 1 point, like a regular pick -
  the slot is a bonus, never a penalty
- **Regular**: 1 point each (anywhere in setlist); regular picks fill out the
  13, so there are 11 / 10 / 9 of them for 1 / 2 / 3-set shows
- **Maximum**: 17 / 19 / 21 points for 1 / 2 / 3-set shows (see
  `getMaxPoints()` in `src/lib/pick-rules.ts`)
- An opener pick's slot settles once its set starts, a later set or the encore
  starts without that set, or the show is final; an unplayed pick is then
  missed, but still flips to 1 point if the song is played later
- An encore or regular pick that hasn't been played stays pending until the
  show is final, since more songs can follow
- `wasPlayed` is the pick's outcome for every pick type: `true` once played
  anywhere in the show, `false` once missed, `null` while pending; an
  opener/encore slot hit is `pointsEarned` reaching the full 3 (`isSlotHit()`),
  which is what Perfect Opener / Perfect Closer and the profile hit rates use

---

## 🧪 Testing Locally

### 1. Start Dev Server

```bash
npm run dev
```

### 2. Check Scoring Status

`GET /api/score` is not a read-only status check — it runs a scoring pass,
same as `POST` (Vercel cron calls it with `GET`). Check pending shows in the
database or the server logs instead.

### 3. Manually Trigger Scoring

```bash
# POST - Run scoring now (requires CRON_SECRET; returns 401 without it)
curl -X POST http://localhost:3000/api/score \
  -H "Authorization: Bearer $CRON_SECRET"

# Response: one entry per show checked (full example in docs/CRON_JOBS.md)
# {
#   "success": true,
#   "duration": "1195ms",
#   "showsProcessed": 1,
#   "results": [
#     {
#       "showId": "abc123",
#       "showDate": "2025-01-15",
#       "status": "live",        // "live", "final" or "no_setlist"
#       "songCount": 12,
#       "submissionsProcessed": 8,
#       "submissionsUpdated": 5,
#       "setlist": { ... }
#     }
#   ]
# }
```

### 4. Set Up Test Data

**Submit picks for the show** (via UI at `/pick/[showId]`) while it's still unlocked

**Then lock it:**

```sql
UPDATE "Show"
SET "lockTime" = NOW() - INTERVAL '2 hours'  -- Lock 2 hours ago
WHERE id = 'your-show-id';
```

**Run scoring:**

```bash
curl -X POST http://localhost:3000/api/score \
  -H "Authorization: Bearer $CRON_SECRET"
```

**Check results** (via UI at `/results/[showId]` - coming soon)

---

## 📊 API Endpoints

### Scoring

- **POST /api/score** - Trigger scoring (cron)
- **GET /api/score** - Check pending shows

### Results

- **GET /api/results/[showId]** - A show's status and setlist, with the caller's scored picks if they made any (public)
  - Returns: picks, scores, setlist, show status

---

## 🔧 Database Queries

### Check Show Lock Status

```sql
SELECT
  id,
  venue,
  "showDate",
  timezone,
  "lockTime",
  "isComplete",
  "lastScoredAt"
FROM "Show"
WHERE id = 'your-show-id';
```

### Check Submissions

```sql
SELECT
  u.email,
  s."isScored",
  s."totalPoints",
  s."lastSongCount",
  COUNT(p.id) as pick_count
FROM "Submission" s
JOIN "User" u ON s."userId" = u.id
LEFT JOIN "Pick" p ON p."submissionId" = s.id
WHERE s."showId" = 'your-show-id'
GROUP BY u.email, s."isScored", s."totalPoints", s."lastSongCount";
```

### Check Pick Scores

```sql
SELECT
  u.email,
  so.name as song,
  p."pickType",
  p."wasPlayed",
  p."pointsEarned"
FROM "Pick" p
JOIN "Submission" su ON p."submissionId" = su.id
JOIN "User" u ON su."userId" = u.id
JOIN "Song" so ON p."songId" = so.id
WHERE su."showId" = 'your-show-id'
ORDER BY u.email, p."pickType";
```

---

## 🚨 Troubleshooting

### "Show has already started. Submissions are locked."

- Check show's `lockTime`: `SELECT "lockTime" FROM "Show" WHERE id = '...'`
- If lock time is wrong, set or clear the override on `/admin/shows` (only until the setlist starts)

### Scoring not running

1. Check cron is configured: `vercel.json` should have `*/10 * * * *`
2. Check `CRON_SECRET` env var is set — every cron endpoint rejects all requests without it
3. Manually trigger: `curl -X POST http://localhost:3000/api/score -H "Authorization: Bearer $CRON_SECRET"`
4. Check server logs for errors

### Scores not updating

1. Check the lock time has passed: `lockTime <= NOW()`
2. Check Phish.net API is returning setlist
3. Check `lastScoredAt` is updating
4. Check `lastSongCount` is incrementing

### Timezone issues

1. Check the show's stored values: `SELECT timezone, state, "lockTime", "lockTimeOverride" FROM "Show"`
2. Run the tour sync cron (`/api/sync-tours`), which recalculates `timezone` and `lockTime` for incomplete phish.net tour shows
3. Otherwise set the lock time on `/admin/shows`; changing `timezone` alone doesn't move a stored `lockTime`

---

## 🎸 Example Flow

1. **User submits picks at 6:30 PM ET**
   - Show date: 2025-01-15
   - Venue: Madison Square Garden, NY
   - Timezone: America/New_York
   - Lock time: 2025-01-15 19:00:00 EST (midnight UTC)

2. **7:00 PM ET - Show locks**
   - New submissions rejected
   - Existing submissions can no longer be edited

3. **7:35 PM ET - Show starts**
   - Phish.net API gets first song
   - Cron job (next 10-min interval) scores:
     - Set 1 opener picks scored (Set 2/3 opener picks wait for their set)
     - Other picks not scored yet (no encore)

4. **8:45 PM ET - Set 1 ends**
   - Multiple songs added
   - Regular picks scored progressively

5. **10:30 PM ET - Encore starts**
   - Encore songs appear in setlist
   - Encore picks scored as the songs are added
   - The last song is added around 10:45 PM

6. **About 11:45 PM ET - Show becomes final**
   - The first cron run at least 60 minutes after the setlist last changed
     makes the show final (3 hours without an encore)
   - Show marked `isComplete = true`
   - All submissions marked `isScored = true`
   - Final scores calculated

---

## 💡 Tips

- **Local testing**: Set `lockTime` in the past to lock a show (after submitting picks)
- **Admin testing**: Use upcoming admin interface to apply random setlists
- **Vercel cron**: Runs every 10 minutes automatically in production
- **Cost**: Phish.net API calls = # of locked shows × 6/hour (10 min intervals)

---

## 📝 Next Steps

See `IMPLEMENTATION_STATUS.md` for remaining tasks:

- Results page with auto-refresh
- Admin interface for testing
- E2E tests
- Timezone sync script
