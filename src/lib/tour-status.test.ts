import { describe, it, expect, vi, beforeEach } from "vitest"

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
  getTourSummaries,
  getUpcomingTourWarnings,
  nextTourAction,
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

/** Counted submissions as the standings query returns them */
function sub(userId: string, totalPoints: number) {
  return { userId, totalPoints, user: { username: userId } }
}

/**
 * Stubs the submission queries: the distinct player count and the
 * standings both read submission.findMany.
 */
function stubSubmissions(subs: ReturnType<typeof sub>[]) {
  db.submission.findMany.mockImplementation(
    async (args: { distinct?: string[] }) =>
      args.distinct
        ? [...new Set(subs.map((s) => s.userId))].map((userId) => ({ userId }))
        : subs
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
})

describe("getTourSummaries", () => {
  it("adds final show and player counts, skipping players for closed tours", async () => {
    const tour = (id: string, status: string) => ({
      id,
      name: id,
      status,
      startDate: new Date("2026-06-01"),
      endDate: null,
      _count: { shows: 4 },
    })
    db.tour.findMany.mockResolvedValue([
      tour("old", "CLOSED"),
      tour("now", "ACTIVE"),
    ])
    db.show.groupBy.mockResolvedValue([
      { tourId: "old", _count: { _all: 4 } },
      { tourId: "now", _count: { _all: 1 } },
    ])
    stubSubmissions([sub("a", 1), sub("a", 2), sub("b", 3)])

    const summaries = await getTourSummaries()

    expect(
      summaries.map((s) => [s.id, s.finalShowCount, s.playerCount])
    ).toEqual([
      ["old", 4, 0],
      ["now", 1, 2],
    ])
    expect(db.submission.findMany).toHaveBeenCalledTimes(1)
    expect(db.submission.findMany.mock.calls[0][0].where).toMatchObject({
      AND: [expect.anything(), { show: { tourId: "now" } }],
    })
  })

  it("counts no final shows for a tour missing from the group", async () => {
    db.tour.findMany.mockResolvedValue([
      {
        id: "t",
        name: "t",
        status: "FUTURE",
        startDate: new Date(),
        endDate: null,
        _count: { shows: 2 },
      },
    ])
    db.show.groupBy.mockResolvedValue([])
    stubSubmissions([])
    expect((await getTourSummaries())[0]).toMatchObject({
      finalShowCount: 0,
      playerCount: 0,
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
  function stubTour(
    status: string,
    { shows = 3, final = 3, otherActive = null as string | null } = {}
  ) {
    db.tour.findUnique.mockResolvedValue({
      id: "t1",
      name: "Summer Tour 2026",
      status,
      _count: { shows },
    })
    db.show.count.mockResolvedValue(final)
    db.tour.findFirst.mockResolvedValue(
      otherActive ? { name: otherActive } : null
    )
    db.tour.updateMany.mockResolvedValue({ count: 1 })
  }

  it("reports a missing tour", async () => {
    db.tour.findUnique.mockResolvedValue(null)
    expect(await changeTourStatus("nope", "activate")).toEqual({
      status: "not_found",
    })
  })

  it("activates an upcoming tour", async () => {
    stubTour("FUTURE", { final: 0 })
    stubSubmissions([])

    expect(await changeTourStatus("t1", "activate")).toEqual({
      status: "changed",
      tour: { id: "t1", name: "Summer Tour 2026", status: "ACTIVE" },
      awarded: 0,
    })
    expect(db.tour.updateMany).toHaveBeenCalledWith({
      where: { id: "t1", status: "FUTURE" },
      data: { status: "ACTIVE" },
    })
    expect(db.tour.findFirst.mock.calls[0][0].where).toEqual({
      status: "ACTIVE",
      id: { not: "t1" },
    })
  })

  it("blocks without writing when another tour is active", async () => {
    stubTour("FUTURE", { otherActive: "Fall Tour" })
    stubSubmissions([])

    expect(await changeTourStatus("t1", "activate")).toEqual({
      status: "blocked",
      reason: "Fall Tour is active; complete it first",
    })
    expect(db.tour.updateMany).not.toHaveBeenCalled()
  })

  it("blocks completing while shows aren't final, awarding nothing", async () => {
    stubTour("ACTIVE", { final: 1 })
    stubSubmissions([sub("a", 10)])

    expect(await changeTourStatus("t1", "complete")).toEqual({
      status: "blocked",
      reason: "2 shows not final yet",
    })
    expect(grantMock).not.toHaveBeenCalled()
    expect(db.tour.updateMany).not.toHaveBeenCalled()
  })

  it("awards each podium placement, ties included, then completes", async () => {
    stubTour("ACTIVE")
    stubSubmissions([sub("a", 30), sub("b", 30), sub("c", 10), sub("d", 5)])
    grantMock.mockResolvedValueOnce({
      achievement: "1",
      awarded: 2,
      skipped: 0,
    })

    const result = await changeTourStatus("t1", "complete")

    expect(result).toMatchObject({
      status: "changed",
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
    // Awards land before the status changes, so a failed grant can be retried
    expect(grantMock.mock.invocationCallOrder[1]).toBeLessThan(
      db.tour.updateMany.mock.invocationCallOrder[0]
    )
  })

  it("leaves the tour active when an award fails", async () => {
    stubTour("ACTIVE")
    stubSubmissions([sub("a", 30)])
    grantMock.mockRejectedValue(new Error("db down"))

    await expect(changeTourStatus("t1", "complete")).rejects.toThrow("db down")
    expect(db.tour.updateMany).not.toHaveBeenCalled()
  })

  it("closes a completed tour", async () => {
    stubTour("COMPLETED")
    stubSubmissions([sub("a", 30)])

    expect(await changeTourStatus("t1", "close")).toMatchObject({
      status: "changed",
      tour: { status: "CLOSED" },
      awarded: 0,
    })
    expect(grantMock).not.toHaveBeenCalled()
  })

  it("closes an active tour nobody played once it's over", async () => {
    stubTour("ACTIVE")
    stubSubmissions([])

    expect(await changeTourStatus("t1", "close")).toMatchObject({
      status: "changed",
      tour: { status: "CLOSED" },
    })
    expect(db.tour.updateMany.mock.calls[0][0].where).toEqual({
      id: "t1",
      status: "ACTIVE",
    })
  })

  it("reports a tour another admin moved first", async () => {
    stubTour("COMPLETED")
    stubSubmissions([])
    db.tour.updateMany.mockResolvedValue({ count: 0 })

    expect(await changeTourStatus("t1", "close")).toEqual({
      status: "blocked",
      reason: "This tour changed while you were looking; refresh and retry",
    })
  })
})
