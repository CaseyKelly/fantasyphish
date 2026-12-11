import { describe, it, expect, vi, beforeEach } from "vitest"

// achievement-awards.ts imports @/lib/prisma at module load, which would
// construct a real PrismaClient. Swap in the shared mock instead. Vitest
// hoists vi.mock above the imports below.
vi.mock("@/lib/prisma", async () => {
  const { createPrismaMock } = await import("@/test-utils/prisma-mock")
  return { prisma: createPrismaMock() }
})
vi.mock("@/lib/streaks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/streaks")>()),
  getStreaksForAllUsers: vi.fn(),
}))

import { prisma } from "@/lib/prisma"
import { getStreaksForAllUsers } from "@/lib/streaks"
import { resetPrismaMock, type PrismaMock } from "@/test-utils/prisma-mock"
import {
  sanitizeTourName,
  getPlacementSuffix,
  grantAchievement,
  earnAchievement,
  awardShowPickAchievements,
  awardRuleAchievements,
  tourPlacementAchievement,
  SHOW_PICK_RULES,
  PLAYER_RULES,
} from "./achievement-awards"

const db = prisma as unknown as PrismaMock
const streaksMock = vi.mocked(getStreaksForAllUsers)

beforeEach(() => {
  resetPrismaMock(db)
  db.achievement.upsert.mockImplementation(
    async (args: { create: { slug: string } }) => ({
      id: `id-${args.create.slug}`,
    })
  )
  db.userAchievement.createMany.mockImplementation(
    async (args: { data: unknown[] }) => ({ count: args.data.length })
  )
  db.pick.findMany.mockResolvedValue([])
  vi.spyOn(console, "log").mockImplementation(() => {})
  vi.spyOn(console, "error").mockImplementation(() => {})
})

describe("sanitizeTourName", () => {
  it("lowercases and replaces non-alphanumeric runs with a single hyphen", () => {
    expect(sanitizeTourName("Summer Tour 2025")).toBe("summer-tour-2025")
  })

  it("strips leading/trailing hyphens", () => {
    expect(sanitizeTourName("  NYE Run!  ")).toBe("nye-run")
  })

  it("collapses consecutive separators into one hyphen", () => {
    expect(sanitizeTourName("Fall -- Tour")).toBe("fall-tour")
  })
})

describe("getPlacementSuffix", () => {
  it("maps placements to slug suffixes", () => {
    expect(getPlacementSuffix(1)).toBe("champion")
    expect(getPlacementSuffix(2)).toBe("runner-up")
    expect(getPlacementSuffix(3)).toBe("third-place")
  })
})

describe("grantAchievement", () => {
  it("refreshes the achievement from its definition and awards only new players", async () => {
    db.userAchievement.createMany.mockResolvedValue({ count: 1 })

    const result = await grantAchievement("JACKPOT", [
      { userId: "u1", metadata: { songName: "Harpua" } },
      { userId: "u2" },
    ])

    expect(result).toEqual({ achievement: "Jackpot", awarded: 1, skipped: 1 })
    expect(db.achievement.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { slug: "jackpot" },
        update: expect.objectContaining({ name: "Jackpot", icon: "Cat" }),
      })
    )
    expect(db.userAchievement.createMany).toHaveBeenCalledWith({
      data: [
        {
          userId: "u1",
          achievementId: "id-jackpot",
          metadata: { songName: "Harpua" },
        },
        { userId: "u2", achievementId: "id-jackpot", metadata: {} },
      ],
      skipDuplicates: true,
    })
  })

  it("still refreshes the achievement when nobody earns it", async () => {
    const result = await grantAchievement("ICCULUS", [])

    expect(result).toEqual({
      achievement: "Helping Friendly Book",
      awarded: 0,
      skipped: 0,
    })
    expect(db.achievement.upsert).toHaveBeenCalled()
    expect(db.userAchievement.createMany).not.toHaveBeenCalled()
  })

  it("stores a definition's metadata on the achievement itself", async () => {
    await grantAchievement(
      tourPlacementAchievement({ id: "t1", name: "Summer Tour" }, 2),
      [{ userId: "u1" }]
    )

    expect(db.achievement.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { slug: "summer-tour-runner-up" },
        create: expect.objectContaining({
          metadata: { tourId: "t1", tourName: "Summer Tour", placement: 2 },
        }),
      })
    )
  })

  it("throws when the database fails", async () => {
    db.userAchievement.createMany.mockRejectedValue(new Error("boom"))
    await expect(
      grantAchievement("ICCULUS", [{ userId: "u1" }])
    ).rejects.toThrow("boom")
  })
})

describe("earnAchievement", () => {
  it("reports whether the player earned it just now", async () => {
    expect(await earnAchievement("u1", "DONUT_DEVOTEE", { score: 25 })).toBe(
      true
    )
    expect(db.userAchievement.createMany).toHaveBeenCalledWith({
      data: [
        {
          userId: "u1",
          achievementId: "id-donut-devotee",
          metadata: { score: 25 },
        },
      ],
      skipDuplicates: true,
    })

    db.userAchievement.createMany.mockResolvedValue({ count: 0 })
    expect(await earnAchievement("u1", "DONUT_DEVOTEE")).toBe(false)
  })

  it("logs a failure instead of throwing", async () => {
    db.achievement.upsert.mockRejectedValue(new Error("down"))

    expect(await earnAchievement("u1", "ICCULUS")).toBe(false)
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining("Error awarding ICCULUS to user u1"),
      expect.objectContaining({ message: "down" })
    )
  })
})

describe("awardShowPickAchievements", () => {
  const pick = (userId: string, showDate: string, songName = "Tweezer") => ({
    song: { name: songName },
    submission: {
      userId,
      show: { showDate: new Date(showDate), venue: "MSG" },
    },
  })

  it("checks every rule against all shows", async () => {
    const results = await awardShowPickAchievements()

    expect(results.map((r) => r.achievement)).toEqual([
      "Perfect Opener",
      "Perfect Closer",
      "Jackpot",
    ])
    expect(db.pick.findMany).toHaveBeenCalledTimes(3)
    const where = db.pick.findMany.mock.calls[0][0].where
    expect(where.AND).toEqual([SHOW_PICK_RULES.PERFECT_OPENER])
  })

  it("orders picks by show date, then set, then id, so the first is stable", async () => {
    await awardShowPickAchievements()

    expect(db.pick.findMany.mock.calls[0][0].orderBy).toEqual([
      { submission: { show: { showDate: "asc" } } },
      { openerSet: "asc" },
      { id: "asc" },
    ])
  })

  it("limits the picks to one show when given", async () => {
    await awardShowPickAchievements("show-1")

    for (const [args] of db.pick.findMany.mock.calls) {
      expect(args.where.AND).toContainEqual({
        submission: { showId: "show-1" },
      })
    }
  })

  it("grants once per player, recording the first show they earned it at", async () => {
    db.pick.findMany.mockImplementation(
      async (args: { where: { AND: unknown[] } }) =>
        args.where.AND[0] === SHOW_PICK_RULES.JACKPOT
          ? [
              pick("u1", "2025-07-04T00:00:00Z", "Harpua"),
              pick("u1", "2025-08-01T00:00:00Z", "Harpua"),
              pick("u2", "2025-08-01T00:00:00Z", "Harpua"),
            ]
          : []
    )

    const results = await awardShowPickAchievements()

    expect(results[2]).toEqual({
      achievement: "Jackpot",
      awarded: 2,
      skipped: 0,
    })
    expect(db.userAchievement.createMany).toHaveBeenCalledTimes(1)
    expect(db.userAchievement.createMany).toHaveBeenCalledWith({
      data: [
        {
          userId: "u1",
          achievementId: "id-jackpot",
          metadata: {
            showDate: "2025-07-04T00:00:00.000Z",
            venue: "MSG",
            songName: "Harpua",
          },
        },
        {
          userId: "u2",
          achievementId: "id-jackpot",
          metadata: {
            showDate: "2025-08-01T00:00:00.000Z",
            venue: "MSG",
            songName: "Harpua",
          },
        },
      ],
      skipDuplicates: true,
    })
  })
})

describe("awardRuleAchievements", () => {
  // Results come back in this order: the three show-pick achievements, the
  // three player achievements, then the four streak milestones
  const PLAYER = [3, 6] as const
  const STREAKS = [6, 10] as const

  beforeEach(() => {
    db.user.findMany.mockResolvedValue([])
    streaksMock.mockReset()
    streaksMock.mockResolvedValue(new Map())
  })

  it("checks show-pick rules on every show, then player rules, then streak milestones", async () => {
    const { results } = await awardRuleAchievements()

    expect(results.map((r) => r.achievement)).toEqual([
      "Perfect Opener",
      "Perfect Closer",
      "Jackpot",
      "Helping Friendly Book",
      "Sample in a Jar",
      "Donut Devotee",
      "Couch Tour",
      "Tour Rat",
      "Lot Lifer",
      "Never Miss a Sunday Show",
    ])
    // Show-pick rules run across every show, not one
    for (const [args] of db.pick.findMany.mock.calls) {
      expect(args.where.AND).toHaveLength(1)
    }
  })

  it("grants each player achievement to everyone its rule matches", async () => {
    db.user.findMany
      .mockResolvedValueOnce([{ id: "u1" }, { id: "u2" }])
      .mockResolvedValueOnce([{ id: "u3" }])
      .mockResolvedValueOnce([])

    const { results } = await awardRuleAchievements()

    expect(db.user.findMany).toHaveBeenNthCalledWith(1, {
      where: PLAYER_RULES.ICCULUS,
      select: { id: true },
    })
    expect(db.user.findMany).toHaveBeenNthCalledWith(2, {
      where: PLAYER_RULES.SAMPLE_IN_A_JAR,
      select: { id: true },
    })
    expect(db.user.findMany).toHaveBeenNthCalledWith(3, {
      where: { easterEggScore: { score: { gte: 20 } } },
      select: { id: true },
    })
    expect(results.slice(...PLAYER)).toEqual([
      { achievement: "Helping Friendly Book", awarded: 2, skipped: 0 },
      { achievement: "Sample in a Jar", awarded: 1, skipped: 0 },
      { achievement: "Donut Devotee", awarded: 0, skipped: 0 },
    ])
  })

  it("awards streak milestones from each player's best streak, never their current one", async () => {
    streaksMock.mockResolvedValue(
      new Map([
        ["u1", { current: 0, best: 12 }],
        ["u2", { current: 5, best: 5 }],
        ["u3", { current: 1, best: 1 }],
      ])
    )

    const { results } = await awardRuleAchievements()

    expect(results.slice(...STREAKS).map((r) => r.awarded)).toEqual([
      2, 1, 0, 0,
    ])
    const couchTour = db.userAchievement.createMany.mock.calls.find(
      ([args]) => args.data[0]?.achievementId === "id-streak-5"
    )
    expect(couchTour?.[0].data).toEqual([
      {
        userId: "u1",
        achievementId: "id-streak-5",
        metadata: { streakLength: 5 },
      },
      {
        userId: "u2",
        achievementId: "id-streak-5",
        metadata: { streakLength: 5 },
      },
    ])
  })
})

describe("SHOW_PICK_RULES", () => {
  it("only counts opener and encore picks that landed in their slot", () => {
    expect(SHOW_PICK_RULES.PERFECT_OPENER).toEqual({
      pickType: "OPENER",
      pointsEarned: { gte: 3 },
    })
    expect(SHOW_PICK_RULES.PERFECT_CLOSER).toEqual({
      pickType: "ENCORE",
      pointsEarned: { gte: 3 },
    })
  })

  it("matches Harpua by its catalog song, played anywhere", () => {
    expect(SHOW_PICK_RULES.JACKPOT).toEqual({
      wasPlayed: true,
      song: { slug: "harpua" },
    })
  })
})

describe("tourPlacementAchievement", () => {
  it("names one achievement per tour and podium rank", () => {
    expect(
      tourPlacementAchievement({ id: "t1", name: "Fall Tour" }, 1)
    ).toEqual({
      slug: "fall-tour-champion",
      name: "Fall Tour Champion",
      description: "1st place in Fall Tour",
      icon: "🥇",
      category: "RANKING",
      metadata: { tourId: "t1", tourName: "Fall Tour", placement: 1 },
    })
    expect(
      tourPlacementAchievement({ id: "t1", name: "Fall Tour" }, 3)
    ).toEqual(
      expect.objectContaining({
        slug: "fall-tour-third-place",
        name: "Fall Tour Third Place",
        icon: "🥉",
      })
    )
  })
})
