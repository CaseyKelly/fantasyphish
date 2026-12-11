import { timingSafeEqual } from "crypto"
import * as Sentry from "@sentry/nextjs"
import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { withRetry } from "@/lib/db-retry"
import { isProduction } from "@/lib/env"
import { getHourInTimezone } from "@/lib/date-utils"

type MonitorConfig = NonNullable<Parameters<typeof Sentry.withMonitor>[2]>

/** One Vercel cron: where it's served, how it's monitored, when it runs. */
export interface CronJob {
  /** The route's path, as scheduled in vercel.json */
  path: string
  /** Starts every log line the run writes */
  logPrefix: string
  /** Sentry cron monitor, upserted from code on each check-in */
  monitor: { slug: string; config: MonitorConfig }
  /** Skip the run unless at least one tour is active */
  needsActiveTour: boolean
  /**
   * Skip the run unless it lands in this hour at this place. For a job
   * scheduled at more than one UTC hour so that it follows daylight saving
   * time, since Vercel cron schedules are fixed UTC.
   */
  onlyAtLocalHour?: { hour: number; timeZone: string }
}

/**
 * What a job reports when it finishes: any object, sent back as the response
 * body next to `success` and `duration`.
 */
export type CronSummary = object & {
  success?: never
  duration?: never
  skipped?: never
}

// Vercel's default function timeout is 300s, so a run still in progress
// after a few minutes was killed without sending its closing check-in.
function dailyAt(schedule: string): MonitorConfig {
  return {
    schedule: { type: "crontab", value: schedule },
    checkinMargin: 30,
    maxRuntime: 10,
    timezone: "UTC",
  }
}

/**
 * Every Vercel cron. Each schedule must match the path's entries in
 * vercel.json (fixed UTC), and each route file serves its entry with
 * `cronRoute()`.
 */
export const CRON_JOBS = {
  score: {
    path: "/api/score",
    logPrefix: "[Score:POST]",
    needsActiveTour: true,
    monitor: {
      slug: "fantasyphish-score",
      config: {
        schedule: { type: "crontab", value: "*/10 * * * *" },
        // Must stay under the 10 minute interval, or a missed run would
        // overlap the next one
        checkinMargin: 5,
        maxRuntime: 6,
        timezone: "UTC",
        // One flaky phish.net fetch or database blip shouldn't page; two in
        // a row (20 minutes of stale scores mid-show) should
        failureIssueThreshold: 2,
      },
    },
  },
  syncTours: {
    path: "/api/sync-tours",
    logPrefix: "[Sync Tours]",
    // Between tours this is what brings in the next one as upcoming, so an
    // admin can activate it
    needsActiveTour: false,
    monitor: { slug: "fantasyphish-sync-tours", config: dailyAt("0 6 * * *") },
  },
  syncSongStats: {
    path: "/api/sync-song-stats",
    logPrefix: "[Sync Song Stats]",
    needsActiveTour: true,
    monitor: {
      slug: "fantasyphish-sync-song-stats",
      config: dailyAt("0 7 * * *"),
    },
  },
  awardAchievements: {
    path: "/api/award-achievements",
    logPrefix: "[AwardAchievements:POST]",
    // Only reads the database, and backfills new achievements between tours
    needsActiveTour: false,
    monitor: {
      slug: "fantasyphish-award-achievements",
      config: dailyAt("0 8 * * *"),
    },
  },
  sendReminders: {
    path: "/api/send-reminders",
    logPrefix: "[Send Reminders]",
    needsActiveTour: true,
    // Scheduled at both 18:00 and 19:00 UTC to cover MDT and MST; only the
    // run that lands at noon Mountain sends, and the other is a healthy
    // skipped check-in
    onlyAtLocalHour: { hour: 12, timeZone: "America/Denver" },
    monitor: {
      slug: "fantasyphish-send-reminders",
      config: dailyAt("0 18,19 * * *"),
    },
  },
} satisfies Record<string, CronJob>

/**
 * The route handler for a cron, to export as both GET (Vercel sends GET) and
 * POST (manual triggers such as `npm run watch:scoring`):
 *
 *   const handler = cronRoute(CRON_JOBS.syncSongStats, syncSongStats)
 *   export { handler as GET, handler as POST }
 *
 * Authorizes the request first (`Authorization: Bearer <CRON_SECRET>`; every
 * request is rejected while `CRON_SECRET` is unset), so an unauthorized
 * request never runs the job or checks in. Then, inside the job's Sentry
 * monitor, it skips the run when `onlyAtLocalHour` or `needsActiveTour` says
 * so, and otherwise runs `run`. Responds with one of:
 *
 * - 200 `{ success: true, duration, ...summary }` when the job finished
 * - 200 `{ skipped: true, reason, duration }` when the run was skipped; a
 *   healthy check-in
 * - 500 `{ success: false, error, duration }` when anything threw, the
 *   active-tour check included (a database outage is a failed run, never a
 *   skip); a failed check-in
 *
 * Vercel only schedules crons in production, so runs anywhere else skip the
 * monitor; otherwise Sentry would expect them on schedule and alert on
 * missed runs there.
 */
export function cronRoute(
  job: CronJob,
  run: () => Promise<CronSummary>
): (request: Request) => Promise<NextResponse> {
  return async (request) => {
    const startTime = Date.now()
    const { logPrefix } = job
    const duration = () => `${Date.now() - startTime}ms`
    console.log(
      `${logPrefix} Cron job started at ${new Date(startTime).toISOString()}`
    )

    const authError = authorize(request, logPrefix)
    if (authError) return authError

    const monitored = isProduction()
    try {
      const outcome = monitored
        ? await Sentry.withMonitor(
            job.monitor.slug,
            () => attempt(job, run),
            job.monitor.config
          )
        : await attempt(job, run)

      if ("summary" in outcome) {
        console.log(`${logPrefix} ✓ Complete in ${duration()}`)
        return NextResponse.json({
          success: true,
          duration: duration(),
          ...outcome.summary,
        })
      } else {
        console.log(`${logPrefix} Skipping: ${outcome.skipped}`)
        return NextResponse.json({
          skipped: true,
          reason: outcome.skipped,
          duration: duration(),
        })
      }
    } catch (error) {
      console.error(`${logPrefix} ✗ Failed after ${duration()}:`, error)
      return NextResponse.json(
        {
          success: false,
          error: error instanceof Error ? error.message : String(error),
          duration: duration(),
        },
        { status: 500 }
      )
    } finally {
      // Serverless functions can freeze once the response is sent, so send
      // the check-ins before returning
      if (monitored) await Sentry.flush(2000)
    }
  }
}

type Outcome = { skipped: string } | { summary: CronSummary }

async function attempt(
  job: CronJob,
  run: () => Promise<CronSummary>
): Promise<Outcome> {
  if (job.onlyAtLocalHour) {
    const { hour, timeZone } = job.onlyAtLocalHour
    if (getHourInTimezone(new Date(), timeZone) !== hour) {
      return { skipped: `Not ${hour}:00 in ${timeZone}` }
    }
  }
  if (job.needsActiveTour && !(await hasActiveTour())) {
    return { skipped: "No active tours" }
  }
  return { summary: await run() }
}

async function hasActiveTour(): Promise<boolean> {
  const activeTours = await withRetry(
    () => prisma.tour.count({ where: { status: "ACTIVE" } }),
    { operationName: "count active tours" }
  )
  return activeTours > 0
}

/**
 * `null` when the request carries `Authorization: Bearer <CRON_SECRET>`,
 * otherwise the response to return. The `User-Agent` header is never
 * trusted, since any caller can set it.
 */
function authorize(request: Request, logPrefix: string): NextResponse | null {
  const cronSecret = process.env.CRON_SECRET

  if (!cronSecret) {
    console.error(`${logPrefix} ✗ CRON_SECRET not configured`)
    return NextResponse.json(
      { error: "CRON_SECRET not configured" },
      { status: 500 }
    )
  }

  const expected = Buffer.from(`Bearer ${cronSecret}`)
  const actual = Buffer.from(request.headers.get("authorization") ?? "")

  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    console.error(`${logPrefix} ✗ Unauthorized request`)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  return null
}
