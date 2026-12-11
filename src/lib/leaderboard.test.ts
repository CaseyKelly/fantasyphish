import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

vi.mock("@/lib/prisma", async () => {
  const { createPrismaMock } = await import("@/test-utils/prisma-mock")
  return { prisma: createPrismaMock() }
})
vi.mock("@/lib/streaks", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/streaks")>()
  return { ...actual, getStreaksForUsers: vi.fn(actual.getStreaksForUsers) }
})

import { prisma } from "@/lib/prisma"
import { getStreaksForUsers } from "@/lib/streaks"
import { resetPrismaMock, type PrismaMock } from "@/test-utils/prisma-mock"
import {
  tourSubmissionWhere,
  showSubmissionWhere,
  tourLeaderboard,
  showLeaderboard,
  getTourStandings,
} from "./leaderboard"

const db = prisma as unknown as PrismaMock

beforeEach(() => {
  resetPrismaMock(db)
})

// The counted rule, as countedSubmissionWhere() builds it at any moment
const COUNTED = {
  OR: [
    { isScored: true },
    { isScored: false, show: { lockTime: { lte: expect.any(Date) } } },
  ],
}

describe("tourSubmissionWhere", () => {
  it("narrows the counted rule to the given tour", () => {
    expect(tourSubmissionWhere("tour-123")).toEqual({
      AND: [COUNTED, { show: { tourId: "tour-123" } }],
    })
  })
})

describe("showSubmissionWhere", () => {
  it("narrows the counted rule to the given show", () => {
    expect(showSubmissionWhere("show-456")).toEqual({
      AND: [COUNTED, { showId: "show-456" }],
    })
  })
})

describe("tourLeaderboard", () => {
  function sub(
    showId: string,
    showDate: string,
    totalPoints: number | null,
    played: (boolean | null)[]
  ) {
    return {
      isScored: true,
      totalPoints,
      show: {
        id: showId,
        lockTime: new Date(showDate),
        showDate: new Date(showDate),
        venue: "V",
        city: null,
        state: null,
        setCount: 2,
      },
      picks: played.map((wasPlayed, i) => ({
        id: `${showId}-p${i}`,
        wasPlayed,
        pointsEarned: wasPlayed ? 1 : null,
        pickType: "REGULAR",
        openerSet: null,
        song: { name: `Song ${i}` },
      })),
    }
  }

  it("totals, averages, ranks with ties, and sorts picks newest show first", async () => {
    db.user.findMany.mockResolvedValue([
      {
        id: "u1",
        username: "alice",
        submissions: [
          sub("s1", "2025-07-01", 5, [true, true, false]),
          sub("s2", "2025-07-02", 4, [true]),
        ],
      },
      {
        id: "u2",
        username: "bob",
        submissions: [sub("s1", "2025-07-01", 9, [])],
      },
      {
        id: "u3",
        username: "carol",
        submissions: [sub("s1", "2025-07-01", null, [null])],
      },
    ])
    // Streak lookups: locked shows + all submissions
    db.show.findMany.mockResolvedValue([
      { id: "s1" },
      { id: "s2" },
      { id: "s3" },
    ])
    db.submission.findMany.mockResolvedValue([
      { userId: "u1", showId: "s1" },
      { userId: "u1", showId: "s2" },
      { userId: "u1", showId: "s3" },
      { userId: "u2", showId: "s3" },
    ])

    const board = await tourLeaderboard("tour-1")

    expect(board.map((e) => [e.username, e.totalPoints, e.rank])).toEqual([
      ["alice", 9, 1],
      ["bob", 9, 1],
      ["carol", 0, 3],
    ])
    const alice = board[0]
    expect(alice.showsPlayed).toBe(2)
    expect(alice.avgPoints).toBe(4.5)
    expect(alice.showStreak).toBe(3)
    expect(alice.picksByShow.map((p) => p.show.id)).toEqual(["s2", "s1"])
    expect(alice.picksByShow[1].pickView.regulars[2]).toEqual({
      id: "s1-p2",
      songName: "Song 2",
      label: "Regular",
      outcome: "missed",
      points: 0,
    })
    expect(board[1].showStreak).toBeNull()
    expect(board[2].picksByShow[0].pickView.totalPoints).toBeNull()
  })

  it("handles users with no submissions in scope", async () => {
    db.user.findMany.mockResolvedValue([
      { id: "u1", username: "alice", submissions: [] },
    ])
    db.show.findMany.mockResolvedValue([])
    db.submission.findMany.mockResolvedValue([])
    const [entry] = await tourLeaderboard("tour-1")
    expect(entry).toMatchObject({
      avgPoints: 0,
      showsPlayed: 0,
      totalPoints: 0,
    })
  })

  it("shows no streak for a player the streak lookup left out", async () => {
    db.user.findMany.mockResolvedValue([
      { id: "u1", username: "alice", submissions: [] },
    ])
    vi.mocked(getStreaksForUsers).mockResolvedValueOnce(new Map())
    const [entry] = await tourLeaderboard("tour-1")
    expect(entry.showStreak).toBeNull()
  })
})

describe("showLeaderboard", () => {
  it("ranks the show's counted submissions alone", async () => {
    db.user.findMany.mockResolvedValue([])
    db.show.findMany.mockResolvedValue([])
    db.submission.findMany.mockResolvedValue([])
    expect(await showLeaderboard("show-1")).toEqual([])
    const query = db.user.findMany.mock.calls[0][0]
    expect(query.where).toEqual({
      submissions: { some: { AND: [COUNTED, { showId: "show-1" }] } },
    })
  })
})

describe("getTourStandings", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it("totals each player's submissions under the live leaderboard rule and ranks them", async () => {
    const sub = (totalPoints: number | null) => ({
      isScored: true,
      totalPoints,
      show: { lockTime: new Date("2026-07-01T00:00:00Z") },
      picks: [],
    })
    const user = (id: string, ...points: (number | null)[]) => ({
      id,
      username: id,
      submissions: points.map(sub),
    })
    db.user.findMany.mockResolvedValue([
      user("alice", 10, 2),
      user("bob", 7),
      user("carol", 12),
      user("dave", null),
    ])

    // Pin the clock: the where clause embeds "now" as the lock-time cutoff
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-08-01T00:00:00Z"))

    const standings = await getTourStandings("tour-1")

    expect(db.user.findMany.mock.calls[0][0].where).toEqual({
      submissions: { some: tourSubmissionWhere("tour-1") },
    })
    expect(standings).toEqual([
      {
        userId: "alice",
        username: "alice",
        totalPoints: 12,
        showsPlayed: 2,
        avgPoints: 6,
        rank: 1,
      },
      {
        userId: "carol",
        username: "carol",
        totalPoints: 12,
        showsPlayed: 1,
        avgPoints: 12,
        rank: 1,
      },
      {
        userId: "bob",
        username: "bob",
        totalPoints: 7,
        showsPlayed: 1,
        avgPoints: 7,
        rank: 3,
      },
      {
        userId: "dave",
        username: "dave",
        totalPoints: 0,
        showsPlayed: 1,
        avgPoints: 0,
        rank: 4,
      },
    ])
  })
})
