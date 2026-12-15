import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
  type Mock,
} from "vitest"
import { readFileSync } from "fs"
import path from "path"

vi.mock("@/lib/prisma", async () => {
  const { createPrismaMock } = await import("@/test-utils/prisma-mock")
  return { prisma: createPrismaMock() }
})
vi.mock("@sentry/nextjs", async () => {
  const { createSentryMock } = await import("@/test-utils/sentry-mock")
  return createSentryMock()
})
// Each cron's job, so the wiring test can tell which one a route ran
vi.mock("@/lib/show-scoring", () => ({ scoreLockedShows: vi.fn() }))
vi.mock("@/lib/tour-sync", () => ({ syncCurrentAndNextYear: vi.fn() }))
vi.mock("@/lib/song-stats", () => ({ syncSongStats: vi.fn() }))
vi.mock("@/lib/achievement-awards", () => ({ awardRuleAchievements: vi.fn() }))
vi.mock("@/lib/reminders", () => ({ sendPickReminders: vi.fn() }))

import { prisma } from "@/lib/prisma"
import * as Sentry from "@sentry/nextjs"
import { scoreLockedShows } from "@/lib/show-scoring"
import { syncCurrentAndNextYear } from "@/lib/tour-sync"
import { syncSongStats } from "@/lib/song-stats"
import { awardRuleAchievements } from "@/lib/achievement-awards"
import { sendPickReminders } from "@/lib/reminders"
import { getHourInTimezone } from "@/lib/date-utils"
import { resetPrismaMock, type PrismaMock } from "@/test-utils/prisma-mock"
import { resetSentryMock, type SentryMock } from "@/test-utils/sentry-mock"
import { makeRequest } from "@/test-utils/request"
import { CRON_JOBS, cronRoute, type CronJob } from "./cron"

const db = prisma as unknown as PrismaMock
const sentry = Sentry as unknown as SentryMock

const testJob: CronJob = {
  path: "/api/test-cron",
  logPrefix: "[Test]",
  needsActiveTour: false,
  monitor: {
    slug: "test-cron",
    config: { schedule: { type: "crontab", value: "0 6 * * *" } },
  },
}

const request = (
  headers: Record<string, string> = { authorization: "Bearer secret" }
) => makeRequest(testJob.path, { headers })

const DURATION = expect.stringMatching(/^\d+ms$/)

// Noon Mountain Daylight Time
const NOON_MDT = new Date("2025-07-04T18:00:00Z")

beforeEach(() => {
  resetPrismaMock(db)
  resetSentryMock(sentry)
  db.tour.count.mockResolvedValue(1)
  vi.stubEnv("CRON_SECRET", "secret")
  vi.stubEnv("VERCEL_ENV", "production")
  vi.spyOn(console, "log").mockImplementation(() => {})
  vi.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("cronRoute", () => {
  describe("authorization", () => {
    it.each([
      ["no secret, even from Vercel-Cron", { "user-agent": "Vercel-Cron" }],
      ["a wrong secret", { authorization: "Bearer nope" }],
      ["an empty secret", { authorization: "Bearer " }],
    ])(
      "rejects %s without running the job or checking in",
      async (_label, headers) => {
        const run = vi.fn()
        const res = await cronRoute(testJob, run)(request(headers))
        expect(res.status).toBe(401)
        expect(await res.json()).toEqual({ error: "Unauthorized" })
        expect(run).not.toHaveBeenCalled()
        expect(sentry.withMonitor).not.toHaveBeenCalled()
      }
    )

    it("rejects every request while CRON_SECRET is unset", async () => {
      vi.stubEnv("CRON_SECRET", "")
      const run = vi.fn()
      for (const authorization of ["Bearer secret", "Bearer ", ""]) {
        const res = await cronRoute(testJob, run)(request({ authorization }))
        expect(res.status).toBe(500)
        expect(await res.json()).toEqual({
          error: "CRON_SECRET not configured",
        })
      }
      expect(run).not.toHaveBeenCalled()
      expect(sentry.checkIns).toEqual([])
    })
  })

  it("runs the job and responds with its summary, checking in ok", async () => {
    const res = await cronRoute(testJob, async () => ({ updated: 3 }))(
      request()
    )

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      success: true,
      duration: DURATION,
      updated: 3,
    })
    expect(sentry.withMonitor).toHaveBeenCalledWith(
      "test-cron",
      expect.any(Function),
      testJob.monitor.config
    )
    expect(sentry.checkIns).toEqual([{ slug: "test-cron", status: "ok" }])
    expect(sentry.flush).toHaveBeenCalled()
  })

  describe("needsActiveTour", () => {
    const gated = { ...testJob, needsActiveTour: true }

    it("skips the run while no tour is active, as a healthy check-in", async () => {
      db.tour.count.mockResolvedValue(0)
      const run = vi.fn()

      const res = await cronRoute(gated, run)(request())

      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({
        skipped: true,
        reason: "No active tours",
        duration: DURATION,
      })
      expect(db.tour.count).toHaveBeenCalledWith({
        where: { status: "ACTIVE" },
      })
      expect(run).not.toHaveBeenCalled()
      expect(sentry.checkIns).toEqual([{ slug: "test-cron", status: "ok" }])
    })

    it("runs the job while a tour is active", async () => {
      const run = vi.fn(async () => ({}))
      expect((await cronRoute(gated, run)(request())).status).toBe(200)
      expect(run).toHaveBeenCalledTimes(1)
    })

    it("never counts tours for a job that runs regardless", async () => {
      db.tour.count.mockResolvedValue(0)
      const run = vi.fn(async () => ({}))
      await cronRoute(testJob, run)(request())
      expect(db.tour.count).not.toHaveBeenCalled()
      expect(run).toHaveBeenCalledTimes(1)
    })

    it("fails the run when the database can't be reached, rather than skipping it", async () => {
      vi.useFakeTimers()
      db.tour.count.mockRejectedValue(new Error("Can't reach database server"))
      const run = vi.fn()

      const pending = cronRoute(gated, run)(request())
      // Let withRetry's retries play out
      await vi.runAllTimersAsync()
      const res = await pending

      expect(res.status).toBe(500)
      expect(await res.json()).toMatchObject({
        success: false,
        error: "Can't reach database server",
      })
      expect(db.tour.count).toHaveBeenCalledTimes(3)
      expect(run).not.toHaveBeenCalled()
      expect(sentry.checkIns).toEqual([{ slug: "test-cron", status: "error" }])
    })
  })

  describe("onlyAtLocalHour", () => {
    const atNoonDenver: CronJob = {
      ...testJob,
      needsActiveTour: true,
      onlyAtLocalHour: { hour: 12, timeZone: "America/Denver" },
    }

    it("skips any other hour before touching the database", async () => {
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(new Date("2025-07-04T19:00:00Z")) // 1 PM MDT
      const run = vi.fn()

      const res = await cronRoute(atNoonDenver, run)(request())

      expect(await res.json()).toEqual({
        skipped: true,
        reason: "Not 12:00 in America/Denver",
        duration: DURATION,
      })
      expect(db.tour.count).not.toHaveBeenCalled()
      expect(run).not.toHaveBeenCalled()
      expect(sentry.checkIns).toEqual([{ slug: "test-cron", status: "ok" }])
    })

    it.each([
      ["daylight", NOON_MDT],
      ["standard", new Date("2025-01-10T19:00:00Z")],
    ])("runs at that hour in %s time", async (_label, now) => {
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(now)
      const run = vi.fn(async () => ({}))
      await cronRoute(atNoonDenver, run)(request())
      expect(run).toHaveBeenCalledTimes(1)
    })
  })

  describe("a failed run", () => {
    it.each([
      ["an Error", new Error("boom"), "boom"],
      ["anything else", "weird", "weird"],
    ])(
      "responds 500 and fails the check-in when the job throws %s",
      async (_label, thrown, message) => {
        const res = await cronRoute(testJob, async () => {
          throw thrown
        })(request())

        expect(res.status).toBe(500)
        expect(await res.json()).toEqual({
          success: false,
          error: message,
          duration: DURATION,
        })
        expect(sentry.checkIns).toEqual([
          { slug: "test-cron", status: "error" },
        ])
        expect(sentry.flush).toHaveBeenCalled()
        expect(console.error).toHaveBeenCalledWith(
          expect.stringMatching(/^\[Test\] ✗ Failed after \d+ms:$/),
          thrown
        )
      }
    )
  })

  it.each(["preview", ""])(
    "runs without a check-in when VERCEL_ENV is %j",
    async (vercelEnv) => {
      vi.stubEnv("VERCEL_ENV", vercelEnv)

      const ran = await cronRoute(testJob, async () => ({}))(request())
      const failed = await cronRoute(testJob, async () => {
        throw new Error("boom")
      })(request())

      expect(ran.status).toBe(200)
      expect(failed.status).toBe(500)
      expect(sentry.withMonitor).not.toHaveBeenCalled()
      expect(sentry.flush).not.toHaveBeenCalled()
    }
  )
})

describe("CRON_JOBS", () => {
  const vercel = JSON.parse(
    readFileSync(path.resolve(__dirname, "../../vercel.json"), "utf8")
  ) as { crons: { path: string; schedule: string }[] }
  const jobs = Object.entries(CRON_JOBS) as [keyof typeof CRON_JOBS, CronJob][]
  const scheduledHours = (cronPath: string): number[] =>
    vercel.crons
      .filter((cron) => cron.path === cronPath)
      .map((cron) => Number(cron.schedule.split(" ")[1]))

  it("has exactly one job for every cron in vercel.json", () => {
    const paths = jobs.map(([, job]) => job.path)
    expect(new Set(paths).size).toBe(paths.length)
    expect(new Set(paths)).toEqual(
      new Set(vercel.crons.map((cron) => cron.path))
    )
  })

  it.each(jobs)(
    "%s's monitor matches its vercel.json schedule",
    (_key, job) => {
      // A path scheduled more than once (send-reminders) is one monitor whose
      // hour field lists every scheduled hour
      const schedules = vercel.crons
        .filter((cron) => cron.path === job.path)
        .map((cron) => cron.schedule.split(" "))
      const expected =
        schedules.length === 1
          ? schedules[0].join(" ")
          : [
              schedules[0][0],
              schedules.map((fields) => fields[1]).join(","),
              ...schedules[0].slice(2),
            ].join(" ")
      expect(job.monitor.config.schedule).toEqual({
        type: "crontab",
        value: expected,
      })
      expect(job.monitor.config.timezone).toBe("UTC")
    }
  )

  it("uses a unique slug per monitor", () => {
    const slugs = jobs.map(([, job]) => job.monitor.slug)
    expect(new Set(slugs).size).toBe(slugs.length)
  })

  it.each(jobs.filter(([, job]) => job.onlyAtLocalHour))(
    "%s is scheduled to reach its local hour in both summer and winter",
    (_key, job) => {
      const { hour, timeZone } = job.onlyAtLocalHour!
      for (const day of ["2025-01-15", "2025-07-15"]) {
        const localHours = scheduledHours(job.path).map((utcHour) =>
          getHourInTimezone(
            new Date(`${day}T${String(utcHour).padStart(2, "0")}:00:00Z`),
            timeZone
          )
        )
        expect(localHours).toContain(hour)
      }
    }
  )

  describe("routes", () => {
    const JOB_RUNS: Record<keyof typeof CRON_JOBS, Mock> = {
      score: vi.mocked(scoreLockedShows),
      syncTours: vi.mocked(syncCurrentAndNextYear),
      syncSongStats: vi.mocked(syncSongStats),
      awardAchievements: vi.mocked(awardRuleAchievements),
      sendReminders: vi.mocked(sendPickReminders),
    }

    beforeEach(() => {
      for (const run of Object.values(JOB_RUNS)) {
        run.mockReset()
        run.mockResolvedValue({})
      }
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(NOON_MDT)
    })

    it.each(jobs)(
      "%s's route runs its own job under its own monitor, on GET and POST",
      async (key, job) => {
        const route = (await import(
          path.resolve(__dirname, `../app${job.path}/route.ts`)
        )) as Record<string, (request: Request) => Promise<Response>>
        expect(route.POST).toBe(route.GET)

        const res = await route.GET(
          makeRequest(job.path, {
            headers: { authorization: "Bearer secret" },
          })
        )

        expect(res.status).toBe(200)
        expect(sentry.checkIns).toEqual([
          { slug: job.monitor.slug, status: "ok" },
        ])
        for (const [otherKey, run] of Object.entries(JOB_RUNS)) {
          expect(run).toHaveBeenCalledTimes(otherKey === key ? 1 : 0)
        }
      }
    )
  })
})
