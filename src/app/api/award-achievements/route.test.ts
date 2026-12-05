import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

vi.mock("@/lib/prisma", async () => {
  const { createPrismaMock } = await import("@/test-utils/prisma-mock")
  return { prisma: createPrismaMock() }
})
vi.mock("@sentry/nextjs", async () => {
  const { createSentryMock } = await import("@/test-utils/sentry-mock")
  return createSentryMock()
})
vi.mock("@/lib/streaks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/streaks")>()),
  getStreaksForAllUsers: vi.fn(),
}))

import { prisma } from "@/lib/prisma"
import * as Sentry from "@sentry/nextjs"
import { resetSentryMock, type SentryMock } from "@/test-utils/sentry-mock"
import { getStreaksForAllUsers } from "@/lib/streaks"
import { resetPrismaMock, type PrismaMock } from "@/test-utils/prisma-mock"
import { makeRequest } from "@/test-utils/request"
import { GET, POST } from "./route"

const db = prisma as unknown as PrismaMock
const sentry = Sentry as unknown as SentryMock
const streaksMock = vi.mocked(getStreaksForAllUsers)

const authed = () =>
  makeRequest("/api/award-achievements", {
    method: "POST",
    headers: { authorization: "Bearer secret" },
  })

function pick(userId: string, song = "Tweezer") {
  return {
    submission: {
      userId,
      show: { showDate: new Date("2025-07-04T00:00:00Z"), venue: "MSG" },
    },
    song: { name: song },
  }
}

// Results come back in this order: the three show-pick achievements,
// ICCULUS, SAMPLE_IN_A_JAR, DONUT_DEVOTEE, then the four streak milestones
const SHOW_PICKS = [0, 3]
const ICCULUS = 3
const SAMPLE_IN_A_JAR = 4
const DONUT_DEVOTEE = 5
const STREAKS = [6, 10]

beforeEach(() => {
  resetPrismaMock(db)
  resetSentryMock(sentry)
  streaksMock.mockReset()
  streaksMock.mockResolvedValue(new Map())
  db.achievement.upsert.mockImplementation(
    async (args: { create: { name: string; slug: string } }) => ({
      id: args.create.slug,
      name: args.create.name,
    })
  )
  db.user.findMany.mockResolvedValue([])
  db.pick.findMany.mockResolvedValue([])
  db.userAchievement.createMany.mockImplementation(
    async (args: { data: unknown[] }) => ({ count: args.data.length })
  )
  vi.stubEnv("CRON_SECRET", "secret")
  vi.stubEnv("VERCEL_ENV", "production")
  vi.spyOn(console, "log").mockImplementation(() => {})
  vi.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("/api/award-achievements auth", () => {
  it("fails closed when CRON_SECRET is unset", async () => {
    vi.stubEnv("CRON_SECRET", "")
    const res = await POST(authed())
    expect(res.status).toBe(500)
    expect(db.$disconnect).not.toHaveBeenCalled()
  })

  it("rejects a wrong or missing bearer token, even from Vercel-Cron", async () => {
    const res = await GET(
      makeRequest("/x", { headers: { "user-agent": "Vercel-Cron" } })
    )
    expect(res.status).toBe(401)
  })
})

describe("/api/award-achievements", () => {
  it("checks every achievement, even when no tour is active", async () => {
    db.user.findMany
      .mockResolvedValueOnce([{ id: "u1" }, { id: "u2" }]) // notifications
      .mockResolvedValueOnce([]) // poll voters
    db.userAchievement.createMany.mockResolvedValueOnce({ count: 1 })

    const json = await (await POST(authed())).json()

    expect(json.success).toBe(true)
    expect(json.results).toHaveLength(10)
    expect(
      json.results
        .slice(...SHOW_PICKS)
        .map((r: { achievement: string }) => r.achievement)
    ).toEqual(["Perfect Opener", "Perfect Closer", "Jackpot"])
    expect(db.pick.findMany).toHaveBeenCalledTimes(3)
    expect(json.results[ICCULUS]).toEqual({
      achievement: "Helping Friendly Book",
      awarded: 1,
      skipped: 1,
    })
    expect(json.results[SAMPLE_IN_A_JAR]).toMatchObject({
      awarded: 0,
      skipped: 0,
    })
    expect(json.results[DONUT_DEVOTEE]).toMatchObject({
      achievement: "Donut Devotee",
    })
  })

  it("awards streak milestones by best streak", async () => {
    streaksMock.mockResolvedValue(
      new Map([
        ["u1", { current: 0, best: 12 }],
        ["u2", { current: 5, best: 5 }],
        ["u3", { current: 1, best: 1 }],
      ])
    )

    const json = await (await POST(authed())).json()
    const streaks = json.results.slice(...STREAKS)
    expect(streaks.map((r: { awarded: number }) => r.awarded)).toEqual([
      2, 1, 0, 0,
    ])
  })

  it("awards show-pick achievements once per player across all shows", async () => {
    db.pick.findMany
      .mockResolvedValueOnce([pick("u1"), pick("u1"), pick("u2")]) // openers
      .mockResolvedValueOnce([]) // encores
      .mockResolvedValueOnce([pick("u1", "Harpua")]) // jackpot
    db.userAchievement.createMany
      .mockResolvedValueOnce({ count: 1 }) // u2 already had Perfect Opener
      .mockResolvedValueOnce({ count: 1 })

    const json = await (await GET(authed())).json()
    const [opener, closer, jackpot] = json.results.slice(...SHOW_PICKS)

    expect(opener).toEqual({
      achievement: "Perfect Opener",
      awarded: 1,
      skipped: 1,
    })
    expect(closer).toMatchObject({ awarded: 0, skipped: 0 })
    expect(jackpot).toMatchObject({ awarded: 1, skipped: 0 })
    expect(db.userAchievement.createMany.mock.calls[0][0].data[0]).toEqual({
      userId: "u1",
      achievementId: "perfect-opener",
      metadata: {
        showDate: "2025-07-04T00:00:00.000Z",
        venue: "MSG",
        songName: "Tweezer",
      },
    })
  })

  it("returns 500 with details when something throws", async () => {
    db.achievement.upsert.mockRejectedValueOnce(new Error("db down"))
    const res = await POST(authed())
    expect(res.status).toBe(500)
    expect((await res.json()).details).toBe("db down")
  })

  it("stringifies non-Error failures", async () => {
    streaksMock.mockRejectedValue("weird")
    expect((await (await POST(authed())).json()).details).toBe("weird")
  })
})

describe("/api/award-achievements cron monitor", () => {
  it("does not check in for an unauthorized request", async () => {
    await POST(makeRequest("/x", { headers: { authorization: "Bearer nope" } }))
    expect(sentry.withMonitor).not.toHaveBeenCalled()
    expect(sentry.checkIns).toEqual([])
  })

  it("checks in ok when there is nothing to do", async () => {
    expect((await GET(authed())).status).toBe(200)
    expect(sentry.checkIns).toEqual([
      { slug: "fantasyphish-award-achievements", status: "ok" },
    ])
  })

  it("marks the check-in failed when the job returns a 500", async () => {
    db.achievement.upsert.mockRejectedValueOnce(new Error("db down"))
    expect((await POST(authed())).status).toBe(500)
    expect(sentry.checkIns).toEqual([
      { slug: "fantasyphish-award-achievements", status: "error" },
    ])
  })
})
