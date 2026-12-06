import { describe, it, expect, vi, beforeEach } from "vitest"
import { Prisma } from "@prisma/client"

vi.mock("@/lib/prisma", async () => {
  const { createPrismaMock } = await import("@/test-utils/prisma-mock")
  return { prisma: createPrismaMock() }
})

import { prisma } from "@/lib/prisma"
import { resetPrismaMock, type PrismaMock } from "@/test-utils/prisma-mock"
import {
  currentShow,
  currentShowWhere,
  currentTour,
  hasPastTours,
  nextOpenShow,
  openShowWhere,
  pastTours,
  pastTourWhere,
} from "./schedule"

const db = prisma as unknown as PrismaMock
const NOW = new Date("2025-07-05T03:00:00Z")
const DAY = 24 * 60 * 60 * 1000

beforeEach(() => {
  vi.clearAllMocks()
  resetPrismaMock(db)
})

describe("currentShowWhere", () => {
  it("is not final and not stalled without a setlist 24 hours past lock", () => {
    expect(currentShowWhere(NOW)).toEqual({
      isComplete: false,
      NOT: {
        setlistJson: { equals: Prisma.AnyNull },
        lockTime: { lt: new Date(NOW.getTime() - DAY) },
      },
    })
  })
})

describe("openShowWhere", () => {
  it("is not final with the lock time still ahead", () => {
    expect(openShowWhere(NOW)).toEqual({
      isComplete: false,
      lockTime: { gt: NOW },
    })
  })
})

describe("currentShow", () => {
  it("takes the earliest show that could be current, with its tour", async () => {
    db.show.findFirst.mockResolvedValue({ id: "s1" })
    expect(await currentShow(NOW)).toEqual({ id: "s1" })
    expect(db.show.findFirst).toHaveBeenCalledWith({
      where: currentShowWhere(NOW),
      orderBy: [{ showDate: "asc" }, { lockTime: "asc" }],
      include: { tour: true },
    })
  })

  it("can be limited to one tour", async () => {
    db.show.findFirst.mockResolvedValue(null)
    expect(await currentShow(NOW, { tourId: "t1" })).toBeNull()
    expect(db.show.findFirst.mock.calls[0][0].where).toEqual({
      ...currentShowWhere(NOW),
      tourId: "t1",
    })
  })
})

describe("nextOpenShow", () => {
  it("takes the earliest show still open for picks", async () => {
    db.show.findFirst.mockResolvedValue({ id: "s2" })
    expect(await nextOpenShow(NOW)).toEqual({ id: "s2" })
    expect(db.show.findFirst).toHaveBeenCalledWith({
      where: { AND: [openShowWhere(NOW), {}] },
      orderBy: [{ showDate: "asc" }, { lockTime: "asc" }],
      include: { tour: true },
    })
  })

  it("can require the lock to come within a window", async () => {
    await nextOpenShow(NOW, { lockWithinMs: DAY })
    expect(db.show.findFirst.mock.calls[0][0].where).toEqual({
      AND: [
        openShowWhere(NOW),
        { lockTime: { lte: new Date(NOW.getTime() + DAY) } },
      ],
    })
  })
})

describe("currentTour", () => {
  const live = { id: "t-live" }
  const completed = { id: "t-completed" }
  const finished = { id: "t-finished" }
  const upcoming = { id: "t-upcoming" }

  it.each([
    ["an ACTIVE tour with a live show", [live], live],
    ["the most recent COMPLETED tour", [null, completed], completed],
    ["an ACTIVE tour with every show final", [null, null, finished], finished],
    [
      "the earliest ACTIVE tour with a show to come",
      [null, null, null, upcoming],
      upcoming,
    ],
    ["nothing", [null, null, null, null], null],
  ])("falls through to %s", async (_label, results, expected) => {
    for (const result of results) {
      db.tour.findFirst.mockResolvedValueOnce(result)
    }
    expect(await currentTour(NOW)).toEqual(expected)
    expect(db.tour.findFirst).toHaveBeenCalledTimes(results.length)
  })

  it("asks in that order", async () => {
    db.tour.findFirst.mockResolvedValue(null)
    await currentTour(NOW)
    const [liveQuery, completedQuery, finishedQuery, upcomingQuery] =
      db.tour.findFirst.mock.calls.map((call) => call[0])

    // A live show: could be current, and its lock time has passed
    expect(liveQuery).toEqual({
      where: {
        status: "ACTIVE",
        shows: {
          some: { ...currentShowWhere(NOW), lockTime: { lte: NOW } },
        },
      },
      orderBy: { startDate: "asc" },
    })
    expect(completedQuery).toEqual({
      where: { status: "COMPLETED", shows: { some: {} } },
      orderBy: { endDate: "desc" },
    })
    // "every" alone would also match a tour with no shows
    expect(finishedQuery).toEqual({
      where: {
        status: "ACTIVE",
        AND: [
          { shows: { some: {} } },
          { shows: { every: { isComplete: true } } },
        ],
      },
      orderBy: { endDate: "desc" },
    })
    expect(upcomingQuery).toEqual({
      where: { status: "ACTIVE", shows: { some: { isComplete: false } } },
      orderBy: { startDate: "asc" },
    })
  })
})

describe("past tours", () => {
  it("are CLOSED with a counted submission", () => {
    expect(pastTourWhere(NOW)).toEqual({
      status: "CLOSED",
      shows: {
        some: {
          submissions: {
            some: {
              OR: [
                { isScored: true },
                { isScored: false, show: { lockTime: { lte: NOW } } },
              ],
            },
          },
        },
      },
    })
  })

  it("lists them most recent first, with show counts", async () => {
    db.tour.findMany.mockResolvedValue([{ id: "t1" }])
    expect(await pastTours(NOW)).toEqual([{ id: "t1" }])
    expect(db.tour.findMany).toHaveBeenCalledWith({
      where: pastTourWhere(NOW),
      orderBy: { endDate: "desc" },
      include: { _count: { select: { shows: true } } },
    })
  })

  it("tells whether there are any", async () => {
    db.tour.count.mockResolvedValueOnce(0).mockResolvedValueOnce(3)
    expect(await hasPastTours(NOW)).toBe(false)
    expect(await hasPastTours(NOW)).toBe(true)
    expect(db.tour.count).toHaveBeenCalledWith({ where: pastTourWhere(NOW) })
  })
})
