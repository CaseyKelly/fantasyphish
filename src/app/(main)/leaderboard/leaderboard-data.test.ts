import { describe, it, expect, vi, beforeEach } from "vitest"

vi.mock("@/lib/prisma", async () => {
  const { createPrismaMock } = await import("@/test-utils/prisma-mock")
  return { prisma: createPrismaMock() }
})
vi.mock("@/lib/leaderboard", () => ({
  tourLeaderboard: vi.fn(),
  showLeaderboard: vi.fn(),
}))
vi.mock("@/lib/schedule", () => ({
  lastLockedShow: vi.fn(),
  nextOpenShow: vi.fn(),
}))

import { prisma } from "@/lib/prisma"
import { resetPrismaMock, type PrismaMock } from "@/test-utils/prisma-mock"
import { showLeaderboard, tourLeaderboard } from "@/lib/leaderboard"
import { lastLockedShow, nextOpenShow } from "@/lib/schedule"
import { loadLeaderboard } from "./leaderboard-data"

const db = prisma as unknown as PrismaMock
const NOW = new Date("2025-07-05T03:00:00Z")
const entry = (userId: string, rank = 1) =>
  ({ userId, username: userId, totalPoints: 1, rank }) as never

const tour = (status: string) => ({
  id: "t1",
  name: "Summer Tour",
  startDate: new Date("2025-07-01T00:00:00Z"),
  endDate: new Date("2025-07-31T00:00:00Z"),
  status,
})

beforeEach(() => {
  vi.clearAllMocks()
  resetPrismaMock(db)
  db.tour.findUnique.mockResolvedValue(tour("ACTIVE"))
  vi.mocked(tourLeaderboard).mockResolvedValue([entry("tour")])
  vi.mocked(showLeaderboard).mockResolvedValue([entry("show")])
  vi.mocked(lastLockedShow).mockResolvedValue(null)
  vi.mocked(nextOpenShow).mockResolvedValue(null)
})

describe("loadLeaderboard", () => {
  it("is null for a tour that doesn't exist", async () => {
    db.tour.findUnique.mockResolvedValue(null)
    expect(await loadLeaderboard("nope", NOW)).toBeNull()
    expect(db.tour.findUnique).toHaveBeenCalledWith({ where: { id: "nope" } })
  })

  it("has the tour's card, standings and no Show view before any show locks", async () => {
    expect(await loadLeaderboard("t1", NOW)).toEqual({
      tour: {
        name: "Summer Tour",
        startDate: new Date("2025-07-01T00:00:00Z"),
        endDate: new Date("2025-07-31T00:00:00Z"),
        status: "ACTIVE",
        podiumAwarded: false,
        isNyeRun: false,
        hotDogPodium: true,
        nextShow: null,
      },
      tourStandings: [entry("tour")],
      tourPodium: [entry("tour")],
      show: null,
      showStandings: [],
      showPodium: [],
      setlist: null,
    })
    expect(tourLeaderboard).toHaveBeenCalledWith("t1")
    expect(lastLockedShow).toHaveBeenCalledWith(NOW, { tourId: "t1" })
    expect(showLeaderboard).not.toHaveBeenCalled()
  })

  it("puts the tour's next open show on its card", async () => {
    vi.mocked(nextOpenShow).mockResolvedValue({
      id: "show-2",
      showDate: new Date("2025-07-06T00:00:00Z"),
      venue: "MSG",
      city: "New York",
      state: "NY",
    } as never)

    const data = await loadLeaderboard("t1", NOW)

    expect(nextOpenShow).toHaveBeenCalledWith(NOW, { tourId: "t1" })
    expect(data?.tour.nextShow).toEqual({
      showDate: new Date("2025-07-06T00:00:00Z"),
      venue: "MSG",
      city: "New York",
      state: "NY",
    })
  })

  it("marks the New Year's run, and midnight on its New Year's Eve show", async () => {
    db.tour.findUnique.mockResolvedValue({
      ...tour("ACTIVE"),
      startDate: new Date("2026-12-30T00:00:00Z"),
      endDate: new Date("2027-01-02T00:00:00Z"),
    })
    vi.mocked(lastLockedShow).mockResolvedValue({
      id: "nye",
      showDate: new Date("2026-12-31T00:00:00Z"),
      venue: "Madison Square Garden",
      city: "New York",
      state: "NY",
      isComplete: false,
      lockTime: new Date("2027-01-01T00:00:00Z"),
      setlistJson: null,
    })

    const data = await loadLeaderboard("t1", new Date("2027-01-01T01:00:00Z"))

    expect(data?.tour.isNyeRun).toBe(true)
    expect(data?.show?.newYear).toEqual(new Date("2027-01-01T05:00:00Z"))
  })

  it.each(["COMPLETED", "CLOSED"])(
    "marks a %s tour's podium awarded",
    async (status) => {
      db.tour.findUnique.mockResolvedValue(tour(status))
      const data = await loadLeaderboard("t1", NOW)
      expect(data?.tour.podiumAwarded).toBe(true)
    }
  )

  it.each(["FUTURE", "ACTIVE"])(
    "doesn't mark a %s tour's podium awarded",
    async (status) => {
      db.tour.findUnique.mockResolvedValue(tour(status))
      const data = await loadLeaderboard("t1", NOW)
      expect(data?.tour.podiumAwarded).toBe(false)
    }
  )

  it.each([
    ["COMPLETED", "2025-07-01", true],
    ["CLOSED", "2025-07-01", false],
    // The New Year's run
    ["CLOSED", "2026-12-30", true],
  ])(
    "decides whether a %s tour from %s gets the hot dog podium: %s",
    async (status, startDate, hotDogPodium) => {
      db.tour.findUnique.mockResolvedValue({
        ...tour(status),
        startDate: new Date(`${startDate}T00:00:00Z`),
      })
      const data = await loadLeaderboard("t1", NOW)
      expect(data?.tour.hotDogPodium).toBe(hotDogPodium)
    }
  )

  it("puts everyone ranked 1 to 3 on the podium, ties included", async () => {
    const standings = [
      entry("a", 1),
      entry("b", 2),
      entry("c", 3),
      entry("d", 3),
      entry("e", 5),
    ]
    vi.mocked(tourLeaderboard).mockResolvedValue(standings)

    const data = await loadLeaderboard("t1", NOW)

    expect(data?.tourStandings).toEqual(standings)
    expect(data?.tourPodium).toEqual(standings.slice(0, 4))
  })

  it("adds the last locked show with its status, standings, podium and cleaned setlist", async () => {
    vi.mocked(lastLockedShow).mockResolvedValue({
      id: "show-1",
      showDate: new Date("2025-07-04T00:00:00Z"),
      venue: "MSG",
      city: "NYC",
      state: "NY",
      isComplete: false,
      lockTime: new Date("2025-07-04T23:00:00Z"),
      setlistJson: {
        setlistnotes: "<p>Notes &amp; more</p>",
        songs: [
          { song: "Tweezer", set: "1", position: 1, footnote: "<i>tease</i>" },
        ],
      },
    })
    vi.mocked(showLeaderboard).mockResolvedValue([
      entry("show", 1),
      entry("late", 4),
    ])

    const data = await loadLeaderboard("t1", NOW)

    expect(data?.show).toEqual({
      showDate: new Date("2025-07-04T00:00:00Z"),
      venue: "MSG",
      city: "NYC",
      state: "NY",
      status: "live",
      newYear: null,
    })
    expect(showLeaderboard).toHaveBeenCalledWith("show-1")
    expect(data?.showStandings).toEqual([entry("show", 1), entry("late", 4)])
    expect(data?.showPodium).toEqual([entry("show", 1)])
    expect(data?.setlist).toEqual({
      setlistNotes: "Notes & more",
      sets: [
        {
          name: "Set 1",
          songs: [
            {
              song: "Tweezer",
              position: 1,
              footnote: "tease",
              pickId: null,
            },
          ],
        },
      ],
    })
  })
})
