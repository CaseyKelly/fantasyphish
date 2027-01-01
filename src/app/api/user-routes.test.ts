import { describe, it, expect, vi, beforeEach } from "vitest"
import { Prisma } from "@prisma/client"

// Signed-in user endpoints (polls, donut scores, preferences, push) share
// the same auth + achievement mocks, so they're tested together.
vi.mock("@/lib/prisma", async () => {
  const { createPrismaMock } = await import("@/test-utils/prisma-mock")
  return { prisma: createPrismaMock() }
})
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/achievement-awards", () => ({
  earnAchievement: vi.fn(async () => true),
}))

import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { earnAchievement } from "@/lib/achievement-awards"
import { resetPrismaMock, type PrismaMock } from "@/test-utils/prisma-mock"
import { makeRequest, routeParams, sessionFor } from "@/test-utils/request"
import { GET as getPoll, POST as votePoll } from "./polls/[slug]/route"
import { GET as getJam, POST as postJam } from "./easter-egg/score/route"
import { GET as getPrefs, PATCH as patchPrefs } from "./user/preferences/route"
import {
  POST as subscribe,
  DELETE as unsubscribe,
} from "./push/subscribe/route"

const db = prisma as unknown as PrismaMock
const authMock = vi.mocked(auth)
const awardMock = vi.mocked(earnAchievement)

const SLUG = "set2-opener-format"

beforeEach(() => {
  resetPrismaMock(db)
  vi.clearAllMocks()
  authMock.mockResolvedValue(sessionFor())
  vi.spyOn(console, "error").mockImplementation(() => {})
})

describe("GET /api/polls/[slug]", () => {
  const get = (slug = SLUG) => getPoll(makeRequest("/x"), routeParams({ slug }))

  it("requires a session and a known poll", async () => {
    authMock.mockResolvedValueOnce(null as never)
    expect((await get()).status).toBe(401)
    expect((await get("nope")).status).toBe(404)
  })

  it("hides results until the user votes", async () => {
    db.pollVote.findUnique.mockResolvedValue(null)
    expect(await (await get()).json()).toEqual({
      userVote: null,
      results: null,
    })
  })

  it("returns the tally after voting", async () => {
    db.pollVote.findUnique.mockResolvedValue({ option: "yes" })
    db.pollVote.groupBy.mockResolvedValue([
      { option: "yes", _count: { _all: 3 } },
      { option: "no", _count: { _all: 1 } },
    ])
    const json = await (await get()).json()
    expect(json.userVote).toBe("yes")
    expect(json.results.totalVotes).toBe(4)
  })

  it("returns 500 on errors", async () => {
    db.pollVote.findUnique.mockRejectedValue(new Error("x"))
    expect((await get()).status).toBe(500)
  })
})

describe("POST /api/polls/[slug]", () => {
  const vote = (body: unknown, slug = SLUG) =>
    votePoll(makeRequest("/x", { method: "POST", body }), routeParams({ slug }))

  it("requires a session and a known poll", async () => {
    authMock.mockResolvedValueOnce(null as never)
    expect((await vote({ option: "yes" })).status).toBe(401)
    expect((await vote({ option: "yes" }, "nope")).status).toBe(404)
  })

  it("validates the option", async () => {
    expect((await vote({ option: "" })).status).toBe(400)
    expect((await (await vote({ option: "maybe" })).json()).error).toBe(
      "Invalid option"
    )
  })

  it("records the vote, awards the achievement, and returns results", async () => {
    db.pollVote.groupBy.mockResolvedValue([
      { option: "yes", _count: { _all: 1 } },
    ])
    const json = await (await vote({ option: "yes" })).json()
    expect(json.userVote).toBe("yes")
    expect(db.pollVote.create).toHaveBeenCalledWith({
      data: { pollSlug: SLUG, userId: "user-1", option: "yes" },
    })
    expect(awardMock).toHaveBeenCalledWith("user-1", "SAMPLE_IN_A_JAR", {
      pollSlug: SLUG,
    })
  })

  it("returns 409 with the original vote on a repeat", async () => {
    db.pollVote.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("Unique constraint", {
        code: "P2002",
        clientVersion: "test",
      })
    )
    db.pollVote.findUnique.mockResolvedValue({ option: "no" })
    db.pollVote.groupBy.mockResolvedValue([])
    const res = await vote({ option: "yes" })
    expect(res.status).toBe(409)
    expect((await res.json()).userVote).toBe("no")
    expect(awardMock).not.toHaveBeenCalled()
  })

  it("returns 500 on other database errors", async () => {
    db.pollVote.create.mockRejectedValue(new Error("x"))
    expect((await vote({ option: "yes" })).status).toBe(500)
  })
})

describe("GET /api/easter-egg/score", () => {
  it("returns the leaderboard and the signed-in user's best", async () => {
    db.jamScore.findMany.mockResolvedValue([
      { score: 3000, user: { username: "alice" } },
    ])
    db.jamScore.findUnique.mockResolvedValue({ score: 1200 })
    expect(await (await getJam()).json()).toEqual({
      leaderboard: [{ username: "alice", score: 3000 }],
      yourBest: 1200,
    })
  })

  it("omits a personal best for anonymous users or first-timers", async () => {
    db.jamScore.findMany.mockResolvedValue([])
    authMock.mockResolvedValueOnce(null as never)
    expect((await (await getJam()).json()).yourBest).toBeNull()
    db.jamScore.findUnique.mockResolvedValue(null)
    expect((await (await getJam()).json()).yourBest).toBeNull()
    expect(db.jamScore.findUnique).toHaveBeenCalledTimes(1)
  })

  it("returns 500 on errors", async () => {
    db.jamScore.findMany.mockRejectedValue(new Error("x"))
    expect((await getJam()).status).toBe(500)
  })
})

describe("POST /api/easter-egg/score", () => {
  const submit = (body: unknown) =>
    postJam(makeRequest("/x", { method: "POST", body }))

  it("requires a session and a valid set", async () => {
    authMock.mockResolvedValueOnce(null as never)
    expect((await submit({ score: 500, longestJam: 200 })).status).toBe(401)
    expect((await submit({ score: -1, longestJam: 0 })).status).toBe(400)
    expect((await submit({ score: 100, longestJam: 200 })).status).toBe(400)
  })

  it("keeps the existing bests when neither is beaten", async () => {
    db.jamScore.findUnique.mockResolvedValue({ score: 900, longestJam: 400 })
    expect(
      await (await submit({ score: 900, longestJam: 400 })).json()
    ).toEqual({ score: 900, isNewBest: false })
    expect(db.jamScore.upsert).not.toHaveBeenCalled()
    expect(db.jamScore.updateMany).not.toHaveBeenCalled()
  })

  it("saves a first set without the achievement below 20 minutes", async () => {
    db.jamScore.findUnique.mockResolvedValue(null)
    expect(
      await (await submit({ score: 1500, longestJam: 1199 })).json()
    ).toEqual({ score: 1500, isNewBest: true, achievementAwarded: false })
    expect(db.jamScore.upsert).toHaveBeenCalledWith({
      where: { userId: "user-1" },
      create: { userId: "user-1", score: 1500, longestJam: 1199 },
      update: {},
    })
    // If another first save won the race, each best is still only raised
    expect(db.jamScore.updateMany.mock.calls.map(([args]) => args)).toEqual([
      {
        where: { userId: "user-1", score: { lt: 1500 } },
        data: { score: 1500 },
      },
      {
        where: { userId: "user-1", longestJam: { lt: 1199 } },
        data: { longestJam: 1199 },
      },
    ])
    expect(awardMock).not.toHaveBeenCalled()
  })

  it("keeps a longer jam from a shorter set, and the better set", async () => {
    db.jamScore.findUnique.mockResolvedValue({ score: 4000, longestJam: 900 })
    const json = await (await submit({ score: 1300, longestJam: 1250 })).json()
    expect(json).toEqual({
      score: 4000,
      isNewBest: false,
      achievementAwarded: true,
    })
    // Only the longest jam is written, and only if it's still longer, so a
    // better set saved in the meantime is never overwritten
    expect(db.jamScore.upsert).not.toHaveBeenCalled()
    expect(db.jamScore.updateMany.mock.calls.map(([args]) => args)).toEqual([
      {
        where: { userId: "user-1", longestJam: { lt: 1250 } },
        data: { longestJam: 1250 },
      },
    ])
    expect(awardMock).toHaveBeenCalledWith("user-1", "TYPE_II", {
      longestJam: 1250,
    })
  })

  it("keeps the longest jam when only the set is beaten", async () => {
    db.jamScore.findUnique.mockResolvedValue({ score: 1000, longestJam: 900 })
    const json = await (await submit({ score: 2000, longestJam: 500 })).json()
    expect(json.isNewBest).toBe(true)
    expect(db.jamScore.updateMany.mock.calls.map(([args]) => args)).toEqual([
      {
        where: { userId: "user-1", score: { lt: 2000 } },
        data: { score: 2000 },
      },
    ])
  })

  it("returns 500 on errors", async () => {
    db.jamScore.findUnique.mockRejectedValue(new Error("x"))
    expect((await submit({ score: 5, longestJam: 5 })).status).toBe(500)
  })
})

describe("/api/user/preferences", () => {
  const patch = (body: unknown) =>
    patchPrefs(makeRequest("/x", { method: "PATCH", body }))

  it("GET requires a session", async () => {
    authMock.mockResolvedValueOnce(null as never)
    expect((await getPrefs()).status).toBe(401)
  })

  it("GET reports email and push settings", async () => {
    db.user.findUnique.mockResolvedValueOnce({
      emailPickReminders: true,
      _count: { pushSubscriptions: 2 },
    })
    expect(await (await getPrefs()).json()).toEqual({
      emailPickReminders: true,
      hasPushSubscription: true,
    })
    db.user.findUnique.mockResolvedValueOnce(null)
    expect(await (await getPrefs()).json()).toEqual({
      emailPickReminders: false,
      hasPushSubscription: false,
    })
  })

  it("GET returns 500 on errors", async () => {
    db.user.findUnique.mockRejectedValue(new Error("x"))
    expect((await getPrefs()).status).toBe(500)
  })

  it("PATCH requires a session and valid input", async () => {
    authMock.mockResolvedValueOnce(null as never)
    expect((await patch({ emailPickReminders: true })).status).toBe(401)
    expect((await patch({ emailPickReminders: "yes" })).status).toBe(400)
  })

  it("PATCH requires a verified email to turn reminders on", async () => {
    db.user.findUnique.mockResolvedValue({ emailVerified: null })
    const res = await patch({ emailPickReminders: true })
    expect((await res.json()).error).toContain("Verify your email")
    expect(db.user.update).not.toHaveBeenCalled()
  })

  it("PATCH enables reminders and awards ICCULUS", async () => {
    db.user.findUnique.mockResolvedValue({ emailVerified: new Date() })
    expect(await (await patch({ emailPickReminders: true })).json()).toEqual({
      success: true,
      emailPickReminders: true,
    })
    expect(awardMock).toHaveBeenCalledWith("user-1", "ICCULUS")
  })

  it("PATCH disables reminders without checks or awards", async () => {
    await patch({ emailPickReminders: false })
    expect(db.user.findUnique).not.toHaveBeenCalled()
    expect(awardMock).not.toHaveBeenCalled()
  })

  it("PATCH returns 500 on errors", async () => {
    db.user.update.mockRejectedValue(new Error("x"))
    expect((await patch({ emailPickReminders: false })).status).toBe(500)
  })
})

describe("/api/push/subscribe", () => {
  const body = {
    endpoint: "https://push.example/abc",
    keys: { p256dh: "p", auth: "a" },
  }
  const post = (b: unknown) =>
    subscribe(makeRequest("/x", { method: "POST", body: b }))
  const del = (b: unknown) =>
    unsubscribe(makeRequest("/x", { method: "DELETE", body: b }))

  it("requires a session", async () => {
    authMock.mockResolvedValue(null as never)
    expect((await post(body)).status).toBe(401)
    expect((await del({ endpoint: body.endpoint })).status).toBe(401)
  })

  it("validates input", async () => {
    expect((await post({ endpoint: "not-a-url" })).status).toBe(400)
    expect((await del({})).status).toBe(400)
  })

  it("upserts the subscription for the user and awards ICCULUS", async () => {
    expect(await (await post(body)).json()).toEqual({ success: true })
    expect(db.pushSubscription.upsert.mock.calls[0][0]).toMatchObject({
      where: { endpoint: body.endpoint },
      create: { userId: "user-1", p256dh: "p", auth: "a" },
    })
    expect(awardMock).toHaveBeenCalledWith("user-1", "ICCULUS")
  })

  it("only deletes the user's own subscription", async () => {
    await del({ endpoint: body.endpoint })
    expect(db.pushSubscription.deleteMany).toHaveBeenCalledWith({
      where: { endpoint: body.endpoint, userId: "user-1" },
    })
  })

  it("returns 500 on errors", async () => {
    db.pushSubscription.upsert.mockRejectedValue(new Error("x"))
    db.pushSubscription.deleteMany.mockRejectedValue(new Error("x"))
    expect((await post(body)).status).toBe(500)
    expect((await del({ endpoint: body.endpoint })).status).toBe(500)
  })
})
