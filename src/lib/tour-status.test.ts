import { describe, it, expect, vi, beforeEach } from "vitest"
import { Prisma } from "@prisma/client"

vi.mock("@/lib/prisma", async () => {
  const { createPrismaMock } = await import("@/test-utils/prisma-mock")
  return { prisma: createPrismaMock() }
})
vi.mock("@/lib/achievement-awards", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/achievement-awards")>()),
  grantAchievement: vi.fn(),
}))

import { prisma } from "@/lib/prisma"
import { grantAchievement } from "@/lib/achievement-awards"
import { resetPrismaMock, type PrismaMock } from "@/test-utils/prisma-mock"
import {
  changeTourStatus,
  getPodium,
  getTourOverviews,
  getUpcomingTourWarnings,
  nextTourAction,
  statusAfter,
  tourActionBlocker,
  type TourProgress,
} from "./tour-status"

const db = prisma as unknown as PrismaMock
const grantMock = vi.mocked(grantAchievement)

function progress(overrides: Partial<TourProgress> = {}): TourProgress {
  return {
    status: "ACTIVE",
    showCount: 3,
    finalShowCount: 3,
    playerCount: 5,
    ...overrides,
  }
}

/** A player's counted submission */
function sub(userId: string, totalPoints: number) {
  return { userId, totalPoints }
}

/**
 * Stubs the submission queries: the distinct player count reads
 * submission.findMany, the standings read each player's submissions.
 */
function stubSubmissions(subs: ReturnType<typeof sub>[]) {
  const userIds = [...new Set(subs.map((s) => s.userId))]
  db.submission.findMany.mockResolvedValue(
    userIds.map((userId) => ({ userId }))
  )
  db.user.findMany.mockResolvedValue(
    userIds.map((id) => ({
      id,
      username: id,
      submissions: subs
        .filter((s) => s.userId === id)
        .map((s) => ({
          isScored: true,
          totalPoints: s.totalPoints,
          show: { lockTime: new Date("2026-06-01") },
          picks: [],
        })),
    }))
  )
}

/** A tour row as the progress loader reads it */
function tourRow(
  id: string,
  status: string,
  { name = id, shows = 3 }: { name?: string; shows?: number } = {}
) {
  return {
    id,
    name,
    status,
    startDate: new Date("2026-06-01"),
    endDate: null,
    _count: { shows },
  }
}

/** Final show counts per tour, as the progress loader groups them */
function stubFinal(byTour: Record<string, number>) {
  db.show.groupBy.mockResolvedValue(
    Object.entries(byTour).map(([tourId, n]) => ({
      tourId,
      _count: { _all: n },
    }))
  )
}

beforeEach(() => {
  resetPrismaMock(db)
  vi.clearAllMocks()
  grantMock.mockResolvedValue({ achievement: "x", awarded: 1, skipped: 0 })
})

describe("nextTourAction", () => {
  it("moves each status one step forward", () => {
    expect(nextTourAction(progress({ status: "FUTURE" }))).toBe("activate")
    expect(nextTourAction(progress({ status: "ACTIVE" }))).toBe("complete")
    expect(nextTourAction(progress({ status: "COMPLETED" }))).toBe("close")
    expect(nextTourAction(progress({ status: "CLOSED" }))).toBeNull()
  })

  it("closes an active tour that's over and that nobody played", () => {
    expect(nextTourAction(progress({ playerCount: 0 }))).toBe("close")
  })

  it("still completes an active tour nobody has played yet while shows remain", () => {
    // Just activated: no picks yet, so closing it would be a mistake
    expect(
      nextTourAction(progress({ playerCount: 0, finalShowCount: 0 }))
    ).toBe("complete")
  })

  it("never offers close for an active tour with no shows synced yet", () => {
    // No shows means it hasn't happened, not that it's over
    expect(
      nextTourAction(
        progress({ showCount: 0, finalShowCount: 0, playerCount: 0 })
      )
    ).toBe("complete")
  })
})

describe("statusAfter", () => {
  it("lands each step on the next status", () => {
    expect(statusAfter("activate")).toBe("ACTIVE")
    expect(statusAfter("complete")).toBe("COMPLETED")
    expect(statusAfter("close")).toBe("CLOSED")
  })
})

describe("tourActionBlocker", () => {
  it("allows the next step", () => {
    expect(
      tourActionBlocker(progress({ status: "FUTURE" }), "activate", null)
    ).toBeNull()
    expect(tourActionBlocker(progress(), "complete", null)).toBeNull()
    expect(
      tourActionBlocker(progress({ status: "COMPLETED" }), "close", null)
    ).toBeNull()
  })

  it("refuses any step that isn't the next one, so nothing moves back", () => {
    expect(
      tourActionBlocker(progress({ status: "COMPLETED" }), "activate", null)
    ).toBe("This tour is completed; it can only be closed")
    expect(
      tourActionBlocker(progress({ status: "CLOSED" }), "close", null)
    ).toBe("This tour is already closed")
    expect(
      tourActionBlocker(progress({ status: "FUTURE" }), "complete", null)
    ).toBe("This tour is upcoming; it can only be activated")
    expect(tourActionBlocker(progress(), "close", null)).toBe(
      "This tour is active; complete it first"
    )
  })

  it("won't activate a second tour while one is active", () => {
    expect(
      tourActionBlocker(progress({ status: "FUTURE" }), "activate", "Fall Tour")
    ).toBe("Fall Tour is active; complete it first")
  })

  it("won't complete a tour until every show is final", () => {
    expect(
      tourActionBlocker(progress({ finalShowCount: 2 }), "complete", null)
    ).toBe("1 show not final yet")
    expect(
      tourActionBlocker(progress({ finalShowCount: 0 }), "complete", null)
    ).toBe("3 shows not final yet")
  })

  it("won't complete a tour with no shows", () => {
    expect(
      tourActionBlocker(
        progress({ showCount: 0, finalShowCount: 0, playerCount: 0 }),
        "complete",
        null
      )
    ).toBe("No shows synced for this tour yet")
  })
})

describe("getTourOverviews", () => {
  it("adds progress and each tour's next step, skipping players for closed tours", async () => {
    db.tour.findMany.mockResolvedValue([
      tourRow("old", "CLOSED", { shows: 4 }),
      tourRow("now", "ACTIVE", { name: "Summer Tour" }),
      tourRow("next", "FUTURE"),
    ])
    stubFinal({ old: 4, now: 1 })
    stubSubmissions([sub("a", 1), sub("a", 2), sub("b", 3)])

    const overviews = await getTourOverviews()

    expect(
      overviews.map((o) => [
        o.id,
        o.finalShowCount,
        o.playerCount,
        o.action,
        o.blocker,
      ])
    ).toEqual([
      ["old", 4, 0, null, null],
      ["now", 1, 2, "complete", "2 shows not final yet"],
      // Only one tour is active at a time
      ["next", 0, 2, "activate", "Summer Tour is active; complete it first"],
    ])
    expect(db.tour.findMany.mock.calls[0][0].where).toEqual({})
    expect(db.show.groupBy.mock.calls[0][0].where).toEqual({
      isComplete: true,
      tourId: { in: ["old", "now", "next"] },
    })
    // Closed tours skip the player count
    expect(db.submission.findMany).toHaveBeenCalledTimes(2)
    expect(db.submission.findMany.mock.calls[0][0].where).toMatchObject({
      AND: [expect.anything(), { show: { tourId: "now" } }],
    })
  })

  it("doesn't count a tour as the other active tour for itself", async () => {
    db.tour.findMany.mockResolvedValue([tourRow("now", "ACTIVE")])
    stubFinal({ now: 3 })
    stubSubmissions([sub("a", 1)])
    expect((await getTourOverviews())[0]).toMatchObject({
      action: "complete",
      blocker: null,
    })
  })
})

describe("getPodium", () => {
  it("keeps ranks 1-3, ties included", async () => {
    stubSubmissions([
      sub("a", 30),
      sub("b", 20),
      sub("c", 20),
      sub("d", 10),
      sub("e", 5),
    ])
    expect((await getPodium("t")).map((s) => [s.userId, s.rank])).toEqual([
      ["a", 1],
      ["b", 2],
      ["c", 2],
    ])
  })
})

describe("getUpcomingTourWarnings", () => {
  it("looks for upcoming tours with a show locking within a week or in the last day", async () => {
    const now = new Date("2026-06-10T12:00:00Z")
    db.tour.findMany.mockResolvedValue([
      {
        id: "t",
        name: "Summer",
        shows: [{ lockTime: new Date("2026-06-12T23:00:00Z") }],
      },
    ])

    expect(await getUpcomingTourWarnings(now)).toEqual([
      { id: "t", name: "Summer", lockTime: new Date("2026-06-12T23:00:00Z") },
    ])
    const window = {
      isComplete: false,
      lockTime: {
        gte: new Date("2026-06-09T12:00:00Z"),
        lte: new Date("2026-06-17T12:00:00Z"),
      },
    }
    expect(db.tour.findMany.mock.calls[0][0]).toMatchObject({
      where: { status: "FUTURE", shows: { some: window } },
      select: { shows: { where: window } },
    })
  })
})

describe("changeTourStatus", () => {
  /** This tour (as t1), and another active tour if given */
  function stubTours(
    status: string,
    { shows = 3, final = 3, otherActive = null as string | null } = {}
  ) {
    db.tour.findMany.mockResolvedValue([
      tourRow("t1", status, { name: "Summer Tour 2026", shows }),
      ...(otherActive ? [tourRow("t2", "ACTIVE", { name: otherActive })] : []),
    ])
    stubFinal({ t1: final, t2: 0 })
    db.tour.findFirst.mockResolvedValue(null)
    db.tour.updateMany.mockResolvedValue({ count: 1 })
  }

  it("reads this tour and the active one the way the admin page does", async () => {
    stubTours("FUTURE", { final: 0 })
    stubSubmissions([])
    await changeTourStatus("t1", "activate")
    expect(db.tour.findMany.mock.calls[0][0].where).toEqual({
      OR: [{ id: "t1" }, { status: "ACTIVE" }],
    })
  })

  it("reports a missing tour", async () => {
    db.tour.findMany.mockResolvedValue([])
    db.show.groupBy.mockResolvedValue([])
    expect(await changeTourStatus("nope", "activate")).toEqual({
      outcome: "not_found",
    })
  })

  it("activates an upcoming tour in a serializable transaction", async () => {
    stubTours("FUTURE", { final: 0 })
    stubSubmissions([])

    expect(await changeTourStatus("t1", "activate")).toEqual({
      outcome: "changed",
      tour: { id: "t1", name: "Summer Tour 2026", status: "ACTIVE" },
      awarded: 0,
    })
    expect(db.$transaction.mock.calls[0][1]).toEqual({
      isolationLevel: "Serializable",
    })
    // The other-active check runs inside the same transaction as the write
    expect(db.tour.findFirst.mock.calls[0][0].where).toEqual({
      status: "ACTIVE",
      id: { not: "t1" },
    })
    expect(db.tour.updateMany).toHaveBeenCalledWith({
      where: { id: "t1", status: "FUTURE" },
      data: { status: "ACTIVE" },
    })
  })

  it("blocks without writing when another tour is active", async () => {
    stubTours("FUTURE", { otherActive: "Fall Tour" })
    stubSubmissions([])

    expect(await changeTourStatus("t1", "activate")).toEqual({
      outcome: "blocked",
      reason: "Fall Tour is active; complete it first",
    })
    expect(db.$transaction).not.toHaveBeenCalled()
  })

  it("refuses when another tour became active after the first check", async () => {
    stubTours("FUTURE", { final: 0 })
    stubSubmissions([])
    db.tour.findFirst.mockResolvedValue({ name: "Fall Tour" })

    expect(await changeTourStatus("t1", "activate")).toEqual({
      outcome: "blocked",
      reason: "Fall Tour is active; complete it first",
    })
    expect(db.tour.updateMany).not.toHaveBeenCalled()
  })

  it("refuses when Postgres aborts a racing activation", async () => {
    stubTours("FUTURE", { final: 0 })
    stubSubmissions([])
    db.$transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("write conflict", {
        code: "P2034",
        clientVersion: "test",
      })
    )

    expect(await changeTourStatus("t1", "activate")).toEqual({
      outcome: "blocked",
      reason: "This tour changed while you were looking; refresh and retry",
    })
  })

  it.each([
    [
      "on commit, from the pg adapter",
      Object.assign(new Error("TransactionWriteConflict"), {
        cause: { kind: "TransactionWriteConflict" },
      }),
    ],
    [
      "by SQLSTATE alone",
      Object.assign(new Error("serialize"), {
        cause: { originalCode: "40001" },
      }),
    ],
  ])(
    "treats a write conflict reported %s the same way",
    async (_how, error) => {
      stubTours("FUTURE", { final: 0 })
      stubSubmissions([])
      db.$transaction.mockRejectedValue(error)

      expect(await changeTourStatus("t1", "activate")).toMatchObject({
        outcome: "blocked",
      })
    }
  )

  it("rethrows any other database error", async () => {
    stubTours("FUTURE", { final: 0 })
    stubSubmissions([])
    db.$transaction.mockRejectedValueOnce(new Error("disk full"))
    await expect(changeTourStatus("t1", "activate")).rejects.toThrow(
      "disk full"
    )
    db.$transaction.mockRejectedValueOnce("not an object")
    await expect(changeTourStatus("t1", "activate")).rejects.toThrow(
      "not an object"
    )
    db.$transaction.mockRejectedValueOnce(new Error("disk full"))

    await expect(changeTourStatus("t1", "activate")).rejects.toThrow(
      "disk full"
    )
  })

  it("blocks completing while shows aren't final, awarding nothing", async () => {
    stubTours("ACTIVE", { final: 1 })
    stubSubmissions([sub("a", 10)])

    expect(await changeTourStatus("t1", "complete")).toEqual({
      outcome: "blocked",
      reason: "2 shows not final yet",
    })
    expect(grantMock).not.toHaveBeenCalled()
    expect(db.tour.updateMany).not.toHaveBeenCalled()
  })

  it("awards each podium placement, ties included, then completes", async () => {
    stubTours("ACTIVE")
    stubSubmissions([sub("a", 30), sub("b", 30), sub("c", 10), sub("d", 5)])
    grantMock.mockResolvedValueOnce({
      achievement: "1",
      awarded: 2,
      skipped: 0,
    })

    const result = await changeTourStatus("t1", "complete")

    expect(result).toMatchObject({
      outcome: "changed",
      tour: { status: "COMPLETED" },
      awarded: 3,
    })
    // Two champions, nobody second, one third
    expect(grantMock).toHaveBeenCalledTimes(2)
    expect(grantMock.mock.calls[0][0]).toMatchObject({
      slug: "summer-tour-2026-champion",
    })
    expect(grantMock.mock.calls[0][1].map((g) => g.userId)).toEqual(["a", "b"])
    expect(grantMock.mock.calls[0][1][0].metadata).toEqual({
      totalPoints: 30,
      showsPlayed: 1,
    })
    expect(grantMock.mock.calls[1][0]).toMatchObject({
      metadata: { placement: 3 },
    })
    expect(grantMock.mock.calls[1][1].map((g) => g.userId)).toEqual(["c"])
    // Only activating needs the other-active re-check
    expect(db.tour.findFirst).not.toHaveBeenCalled()
    // Awards land before the status changes, so a failed grant can be retried
    expect(grantMock.mock.invocationCallOrder[1]).toBeLessThan(
      db.tour.updateMany.mock.invocationCallOrder[0]
    )
  })

  it("leaves the tour active when an award fails", async () => {
    stubTours("ACTIVE")
    stubSubmissions([sub("a", 30)])
    grantMock.mockRejectedValue(new Error("db down"))

    await expect(changeTourStatus("t1", "complete")).rejects.toThrow("db down")
    expect(db.tour.updateMany).not.toHaveBeenCalled()
  })

  it("closes a completed tour", async () => {
    stubTours("COMPLETED")
    stubSubmissions([sub("a", 30)])

    expect(await changeTourStatus("t1", "close")).toMatchObject({
      outcome: "changed",
      tour: { status: "CLOSED" },
      awarded: 0,
    })
    expect(grantMock).not.toHaveBeenCalled()
  })

  it("closes an active tour nobody played once it's over", async () => {
    stubTours("ACTIVE")
    stubSubmissions([])

    expect(await changeTourStatus("t1", "close")).toMatchObject({
      outcome: "changed",
      tour: { status: "CLOSED" },
    })
    expect(db.tour.updateMany.mock.calls[0][0]).toEqual({
      where: { id: "t1", status: "ACTIVE" },
      data: { status: "CLOSED" },
    })
  })

  it("reports a tour another admin moved first", async () => {
    stubTours("COMPLETED")
    stubSubmissions([])
    db.tour.updateMany.mockResolvedValue({ count: 0 })

    expect(await changeTourStatus("t1", "close")).toEqual({
      outcome: "blocked",
      reason: "This tour changed while you were looking; refresh and retry",
    })
  })
})
