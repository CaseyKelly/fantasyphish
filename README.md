<div align="center">

<a href="https://www.fantasyphish.com"><img src="docs/readme/banner.svg" alt="FantasyPhish: You knew they'd bust out Fluffhead. Now prove it." width="100%" /></a>

<br />

<a href="https://www.fantasyphish.com"><img src="https://img.shields.io/badge/%E2%96%B6%20Play%20now-fantasyphish.com-c23a3a?style=for-the-badge" alt="Play now at fantasyphish.com" /></a>

<br /><br />

[![E2E tests](https://img.shields.io/github/actions/workflow/status/CaseyKelly/fantasyphish/e2e-tests.yml?branch=main&style=flat-square&logo=playwright&label=e2e)](https://github.com/CaseyKelly/fantasyphish/actions/workflows/e2e-tests.yml)
[![Unit tests](https://img.shields.io/github/actions/workflow/status/CaseyKelly/fantasyphish/unit-tests.yml?branch=main&style=flat-square&logo=vitest&logoColor=white&label=unit)](https://github.com/CaseyKelly/fantasyphish/actions/workflows/unit-tests.yml)
[![codecov](https://img.shields.io/codecov/c/github/CaseyKelly/fantasyphish?style=flat-square&logo=codecov&logoColor=white)](https://codecov.io/gh/CaseyKelly/fantasyphish)
[![License: MIT](https://img.shields.io/badge/license-MIT-3d5a6c?style=flat-square)](LICENSE)

<sub>

**[How it works](#how-it-works)** · **[Features](#features)** · **[Under the hood](#under-the-hood)** · **[Run it locally](#running-it-locally)** · **[Docs](#documentation)**

</sub>

<br />

<img src="docs/screenshots/landing.png" alt="FantasyPhish landing page with the song picker" width="100%" />

</div>

## How it works

1. **Make your picks.** Before each show, choose an opener for each set, an encore, and regular songs to fill out 13 picks from Phish's catalog. You can see how long it's been since each song was played.
2. **Picks lock at 7 PM venue time.** That's 7 PM wherever the show is, whether it's Madison Square Garden or the Gorge.
3. **Watch the points roll in.** Scores update live during the show as the setlist comes in from [phish.net](https://phish.net).
4. **Climb the leaderboard.** Every tour has its own standings, with a podium for the top three.

|     | Pick                                             |   Points   |
| :-: | ------------------------------------------------ | :--------: |
| 🛫  | Set opener (first song of each set, one per set) | **3** each |
| 🛬  | Encore (any song in the encore)                  |   **3**    |
| 🎵  | Regular (rest of the 13 picks, played anywhere)  | **1** each |
| 🔁  | Opener/encore pick played anywhere else          |   **1**    |

Admins mark each show as 1, 2 (the default) or 3 sets, which sets how many opener picks it gets. Regular picks fill out the 13, so a perfect show is worth **17 / 19 / 21 points** for 1 / 2 / 3 sets. Opener and encore picks are a bonus, never a penalty: a song that misses its slot but is played anywhere in the show still earns 1 point like a regular pick.

<table>
  <tr>
    <td width="66%"><img src="docs/screenshots/leaderboard.png" alt="Tour leaderboard with the podium on a flying hot dog" /></td>
    <td width="34%"><img src="docs/screenshots/mobile.png" alt="Mobile song picker" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Tour leaderboard</sub></td>
    <td align="center"><sub>Built for the lot: mobile-first, installable PWA</sub></td>
  </tr>
</table>

## Features

- 🎯 **Live, progressive scoring.** A scheduled job re-scores every submission every 10 minutes during a show.
- 🕖 **Locking by time zone.** Each show locks at 7 PM in the venue's own time zone (or an admin override), or as soon as its setlist starts.
- 🏆 **Tour leaderboards** with podiums, averages and pick streaks.
- 🍩 **Achievements with deep cuts** (see the gallery below).
- 🔔 **Reminders** by email and web push at noon Mountain time on show days, sent only if you haven't picked yet.
- 📱 **Installable PWA** with a service worker, so it works like an app on your phone.
- 🗳️ **Polls**, user profiles, and admin tools for impersonating users and resetting shows.

### Achievements

<table>
  <tr>
    <td align="center" width="25%">📖<br /><b>Helping Friendly Book</b><br /><sub>Summon Icculus by turning on notifications</sub></td>
    <td align="center" width="25%">🐱<br /><b>Jackpot</b><br /><sub>Pick Harpua and have it played</sub></td>
    <td align="center" width="25%">🛫<br /><b>Perfect Opener</b><br /><sub>Call a set opener</sub></td>
    <td align="center" width="25%">🛬<br /><b>Perfect Closer</b><br /><sub>Call an encore song</sub></td>
  </tr>
  <tr>
    <td align="center">🛋️<br /><b>Couch Tour</b><br /><sub>Pick 5 shows in a row</sub></td>
    <td align="center">🚐<br /><b>Tour Rat</b><br /><sub>Pick 10 shows in a row</sub></td>
    <td align="center">🎪<br /><b>Lot Lifer</b><br /><sub>Pick 25 shows in a row</sub></td>
    <td align="center">🌞<br /><b>Never Miss a Sunday Show</b><br /><sub>Pick 50 shows in a row</sub></td>
  </tr>
  <tr>
    <td align="center">🍩<br /><b>Donut Devotee</b><br /><sub>Catch 20 donuts in the hidden Donut Catch game</sub></td>
    <td align="center">🫙<br /><b>Sample in a Jar</b><br /><sub>Vote in a site poll</sub></td>
    <td align="center">🦦<br /><b>Fee-dback</b><br /><sub>Send feedback by email</sub></td>
    <td align="center">👶<br /><b>Founding Member</b><br /><sub>Played at the site's launch</sub></td>
  </tr>
</table>

## Under the hood

```mermaid
flowchart LR
    PN[(phish.net API)] -->|setlists, every 10 min| SC[Scoring job<br/>/api/score]
    PN -->|tours & shows, daily| ST[Tour sync job]
    PN -->|song stats, daily| SS[Song stats job]
    SC -->|progressive scores<br/>+ inline achievements| DB[(Neon Postgres<br/>via Prisma)]
    ST --> DB
    SS --> DB
    AA[Achievement backup job] --> DB
    DB --> RM[Reminder job]
    RM -->|email + web push| U((Players))
    DB --> APP[Next.js 16 app<br/>on Vercel]
    APP <--> U

    classDef ext fill:#c23a3a,stroke:#a32e2e,color:#fff
    classDef job fill:#3d5a6c,stroke:#2d4654,color:#fff
    classDef store fill:#1e3340,stroke:#3d5a6c,color:#fff
    classDef app fill:#000,stroke:#3d5a6c,color:#fff
    class PN,U ext
    class SC,ST,SS,AA,RM job
    class DB store
    class APP app
```

### Problems that turned out to be interesting

- **"When does the show start?"** Picks lock at 7 PM in the venue's time zone. `src/lib/timezone.ts` maps each venue's state or province to an IANA time zone and works out the exact lock time, daylight saving included. Vercel's scheduled jobs only run on fixed UTC times, so the reminder job is scheduled twice a day and only the run that lands at noon Mountain actually sends.
- **When is a show over?** The setlist arrives song by song. If a show were marked final as soon as an encore appeared, a double encore would be scored wrong. So the scoring job records when the setlist last changed and makes the show final 60 minutes after its last song once there's an encore, or 3 hours after it without one. Any new song restarts the wait.
- **Matching song names.** "Down with Disease" vs. "Down With Disease" vs. "Down with Disease " all count as the same song. Every comparison goes through one shared normalization function.
- **Awarding achievements twice, safely.** Achievements are awarded during scoring as soon as they're earned, and a daily backup job awards anything that was missed. Both paths check the same rule for each achievement and go through one award function that skips players who already have it, so running them twice never awards anything twice.
- **Preview deploys never touch production data.** Each pull request gets its own Neon database branch. The build applies migrations to that branch's database, and if the preview's database turns out to be production, it skips migrations instead of applying unmerged ones (`src/lib/migration-url.ts`). A stuck migration lock is recovered automatically during the build.
- **Retrying database calls.** Database calls in scheduled jobs go through `withRetry()`, which retries temporary connection errors with exponential backoff.

### Tech stack

<p align="center">
  <img src="https://skillicons.dev/icons?i=nextjs,react,ts,tailwind,prisma,postgres,vercel,sentry,vitest,playwright,githubactions&perline=11" alt="Next.js, React, TypeScript, Tailwind CSS, Prisma, Postgres, Vercel, Sentry, Vitest, Playwright, GitHub Actions" />
</p>

| Layer          | Tools                                                                                                                 |
| -------------- | --------------------------------------------------------------------------------------------------------------------- |
| App            | Next.js 16 (App Router), React 19, TypeScript (strict), Tailwind CSS v4                                               |
| Data           | Prisma 7, Neon Postgres (with per-PR database branches)                                                               |
| Auth           | NextAuth.js v5 (credentials + email verification)                                                                     |
| Notifications  | Resend (email), Web Push, Serwist service worker                                                                      |
| Infrastructure | Vercel (hosting + scheduled jobs), Sentry, Vercel Analytics & Speed Insights                                          |
| Quality        | Vitest unit tests, Playwright E2E tests (4 parallel workers) with axe accessibility checks, CodeQL, Codecov, Renovate |
| Data source    | [phish.net API v5](https://phish.net/api)                                                                             |

## Running it locally

### Prerequisites

- [mise](https://mise.jdx.dev), which installs the exact Node version pinned in `mise.toml` (Node 26)
- A PostgreSQL database (a [Neon](https://neon.tech) branch works well)
- A [phish.net API key](https://phish.net/api) and a [Resend](https://resend.com) API key

### Environment variables

Create a `.env` file **before** running any database commands. Without one, Prisma falls back to a local `postgresql://localhost:5432/fantasyphish` database:

<details>
<summary>Show the <code>.env</code> template</summary>

```bash
DATABASE_URL="postgres://..."         # pooled connection
DIRECT_URL="postgres://..."           # direct connection (used for migrations)
AUTH_SECRET=""                        # openssl rand -base64 32
NEXTAUTH_URL="http://localhost:3000"
NEXT_PUBLIC_APP_URL="http://localhost:3000"
PHISHNET_API_KEY=""
RESEND_API_KEY=""
CRON_SECRET=""                        # optional locally
NEXT_PUBLIC_POSTHOG_KEY=""            # leave empty locally; analytics are off without it
NEXT_PUBLIC_META_PIXEL_ID=""          # leave empty locally; the Meta Pixel is off without it
PRIVATE_VIEWER_EMAIL=""               # account allowed to view owner-only pages
```

</details>

### Setup

```bash
mise install                  # install the pinned Node version
mise exec -- npm install      # install dependencies with that Node

npm run db:migrate            # apply Prisma migrations
npm run db:seed               # seed the song catalog from phish.net
npm run db:sync-tours 2026    # optional: sync tours/shows for a year

npm run dev                   # http://localhost:3000
```

To make yourself an admin:

```sql
UPDATE "User" SET "isAdmin" = true WHERE email = 'you@example.com';
```

### Useful commands

| Command                 | What it does                                 |
| ----------------------- | -------------------------------------------- |
| `npm run test:unit`     | Vitest unit tests                            |
| `npm test`              | Playwright E2E tests                         |
| `npm run lint`          | oxlint (zero warnings allowed)               |
| `npm run typecheck`     | TypeScript type check                        |
| `npm run watch:scoring` | Watch the scoring job locally                |
| `npm run db:branch`     | Create, reset or list Neon database branches |

## Deployment

The app is deployed on Vercel. Pushing to `main` deploys production, and every pull request gets its own preview deploy and database branch. The `build` script runs `prisma migrate deploy` automatically, so schema changes ship with the code and no manual database steps are needed.

Each pull request also gets one automated Claude code review, posted as a PR comment when the PR is opened as non-draft or marked ready for review. To get a fresh review after more pushes, add the `claude-review` label. Details are in `.github/GITHUB_ACTIONS_SETUP.md`.

Scheduled jobs (`vercel.json`). Each one returns early unless at least one tour has status `ACTIVE`; tours that are only upcoming (`FUTURE`) don't turn them on. The one exception is the achievements job, which runs every day so it can backfill new achievements between tours.

| Job                       | Schedule (UTC)                                                           |
| ------------------------- | ------------------------------------------------------------------------ |
| `/api/score`              | Every 10 minutes                                                         |
| `/api/sync-tours`         | Daily at 06:00                                                           |
| `/api/sync-song-stats`    | Daily at 07:00                                                           |
| `/api/award-achievements` | Daily at 08:00                                                           |
| `/api/send-reminders`     | Daily at 18:00 and 19:00 (noon Mountain, either side of daylight saving) |

## Documentation

- [Scoring guide](docs/SCORING_GUIDE.md): how scoring works
- [Scheduled jobs](docs/CRON_JOBS.md): job configuration and monitoring
- [Monitoring guide](docs/MONITORING_GUIDE.md): debugging the scoring job
- [Custom tours](docs/CUSTOM_TOURS.md)
- [Local database setup](docs/LOCAL_DATABASE_SETUP.md)
- [AGENTS.md](AGENTS.md) / [CLAUDE.md](CLAUDE.md): guidelines for AI coding agents

## License

[MIT](LICENSE). Setlist data courtesy of [phish.net](https://phish.net). This is a fan project and is not affiliated with Phish.

<br />

<div align="center">
  <img src="public/android-chrome-192x192.png" alt="" width="32" height="32" />
  <br />
  <sub>Built for the lot by <a href="https://github.com/CaseyKelly">Casey Kelly</a> · See you at the next show</sub>
</div>
