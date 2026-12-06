import { describe, it, expect } from "vitest"
import {
  countedSubmissionWhere,
  isCounted,
  pickBreakdown,
  playerStats,
  type BreakdownPick,
} from "./player-stats"
import { POINTS } from "./pick-rules"

// A played pick earns its full points (a slot hit for opener/encore)
// unless pointsEarned says otherwise
function pick(
  pickType: BreakdownPick["pickType"],
  songName: string,
  wasPlayed: boolean | null,
  pointsEarned: number | null = wasPlayed ? POINTS[pickType] : 0
): BreakdownPick {
  return {
    pickType,
    wasPlayed,
    pointsEarned,
    song: { id: songName, name: songName },
  }
}

const NOW = new Date("2025-07-04T12:00:00Z")
const PAST = new Date("2025-07-03T23:00:00Z")
const FUTURE = new Date("2025-07-04T23:00:00Z")

// A counted submission: scored, its show locked in the past
const COUNTED = { isScored: true, show: { lockTime: PAST } }

function breakdown(submissions: { picks: BreakdownPick[] }[]) {
  return pickBreakdown(
    submissions.map((s) => ({ ...COUNTED, ...s })),
    NOW
  )
}

describe("isCounted", () => {
  it("counts scored submissions whatever the lock time", () => {
    expect(isCounted({ isScored: true, show: { lockTime: FUTURE } }, NOW)).toBe(
      true
    )
  })

  it("counts unscored submissions once their show's lock time has passed", () => {
    expect(isCounted({ isScored: false, show: { lockTime: PAST } }, NOW)).toBe(
      true
    )
    expect(isCounted({ isScored: false, show: { lockTime: NOW } }, NOW)).toBe(
      true
    )
    expect(
      isCounted({ isScored: false, show: { lockTime: FUTURE } }, NOW)
    ).toBe(false)
  })
})

describe("countedSubmissionWhere", () => {
  it("is the database form of isCounted", () => {
    expect(countedSubmissionWhere(NOW)).toEqual({
      OR: [
        { isScored: true },
        { isScored: false, show: { lockTime: { lte: NOW } } },
      ],
    })
  })
})

describe("playerStats", () => {
  function sub(
    totalPoints: number | null,
    played: number,
    picks = 13,
    counted: { isScored: boolean; lockTime: Date } = {
      isScored: true,
      lockTime: PAST,
    }
  ) {
    return {
      isScored: counted.isScored,
      show: { lockTime: counted.lockTime },
      totalPoints,
      picks: Array.from({ length: picks }, (_, i) => ({
        wasPlayed: i < played,
      })),
    }
  }

  it("returns zeros and no best show for a player with no submissions", () => {
    expect(playerStats([], NOW)).toEqual({
      showsPlayed: 0,
      totalPoints: 0,
      avgPoints: 0,
      correctPicks: 0,
      totalPicks: 0,
      accuracy: 0,
      bestShow: null,
    })
  })

  it("totals points and played picks across counted submissions", () => {
    const stats = playerStats([sub(10, 4), sub(5, 2), sub(null, 0)], NOW)
    expect(stats).toMatchObject({
      showsPlayed: 3,
      totalPoints: 15,
      avgPoints: 5,
      correctPicks: 6,
      totalPicks: 39,
      accuracy: Math.round((6 / 39) * 100),
    })
  })

  it("rounds the average to one decimal place", () => {
    expect(playerStats([sub(10, 0), sub(5, 0), sub(5, 0)], NOW).avgPoints).toBe(
      6.7
    )
  })

  it("divides accuracy by the picks actually made", () => {
    expect(playerStats([sub(3, 3, 4)], NOW)).toMatchObject({
      correctPicks: 3,
      totalPicks: 4,
      accuracy: 75,
    })
  })

  it("leaves out submissions that aren't counted yet", () => {
    const upcoming = sub(null, 0, 13, { isScored: false, lockTime: FUTURE })
    const locked = sub(null, 0, 13, { isScored: false, lockTime: PAST })
    expect(playerStats([sub(8, 5), upcoming, locked], NOW)).toMatchObject({
      showsPlayed: 2,
      totalPoints: 8,
      avgPoints: 4,
      totalPicks: 26,
    })
  })

  it("picks the counted submission with the most points as best show, earliest on a tie", () => {
    const first = sub(9, 0)
    const tie = sub(9, 0)
    const upcoming = {
      ...sub(20, 0),
      isScored: false,
      show: { lockTime: FUTURE },
    }
    expect(playerStats([sub(2, 0), first, tie, upcoming], NOW).bestShow).toBe(
      first
    )
  })

  it("treats a best show with no points yet as 0", () => {
    const scored = sub(2, 0)
    expect(playerStats([sub(null, 0), scored], NOW).bestShow).toBe(scored)
  })
})

describe("pickBreakdown", () => {
  it("leaves out submissions that aren't counted yet", () => {
    const result = pickBreakdown(
      [
        { ...COUNTED, picks: [pick("REGULAR", "Fee", true)] },
        {
          isScored: false,
          show: { lockTime: FUTURE },
          picks: [pick("REGULAR", "Ghost", false)],
        },
      ],
      NOW
    )
    expect(result.regular).toEqual({ hits: 1, attempts: 1, rate: 100 })
    expect(result.uniqueSongsPicked).toBe(1)
  })

  it("returns zeros and nulls for a user with no submissions", () => {
    expect(breakdown([])).toEqual({
      opener: { hits: 0, attempts: 0, rate: 0 },
      encore: { hits: 0, attempts: 0, rate: 0 },
      regular: { hits: 0, attempts: 0, rate: 0 },
      bookendShows: 0,
      mostHitsInShow: 0,
      uniqueSongsPicked: 0,
      favoriteSong: null,
      mostReliableSong: null,
    })
  })

  it("splits hits and attempts by pick type", () => {
    const result = breakdown([
      {
        picks: [
          pick("OPENER", "Tweezer", true),
          pick("ENCORE", "Loving Cup", false),
          pick("REGULAR", "Ghost", true),
          pick("REGULAR", "Sand", false),
          pick("REGULAR", "Fee", null),
        ],
      },
      {
        picks: [
          pick("OPENER", "Llama", false),
          pick("ENCORE", "Tweezer Reprise", true),
          pick("REGULAR", "Ghost", true),
        ],
      },
    ])

    expect(result.opener).toEqual({ hits: 1, attempts: 2, rate: 50 })
    expect(result.encore).toEqual({ hits: 1, attempts: 2, rate: 50 })
    expect(result.regular).toEqual({ hits: 2, attempts: 4, rate: 50 })
    expect(result.mostHitsInShow).toBe(2)
    expect(result.uniqueSongsPicked).toBe(7)
  })

  it("counts bookend shows only when opener and an encore both hit", () => {
    const result = breakdown([
      {
        picks: [pick("OPENER", "Tweezer", true), pick("ENCORE", "Slave", true)],
      },
      {
        picks: [
          pick("OPENER", "Tweezer", true),
          pick("ENCORE", "Slave", false),
        ],
      },
      {
        picks: [
          pick("OPENER", "Tweezer", false),
          pick("ENCORE", "Slave", true),
        ],
      },
    ])
    expect(result.bookendShows).toBe(1)
  })

  it("picks the favorite song by pick count and the most reliable by hits", () => {
    const result = breakdown([
      {
        picks: [pick("REGULAR", "Fee", false), pick("REGULAR", "Ghost", true)],
      },
      {
        picks: [pick("REGULAR", "Fee", false), pick("REGULAR", "Ghost", true)],
      },
      { picks: [pick("REGULAR", "Fee", false)] },
    ])
    expect(result.favoriteSong).toEqual({ name: "Fee", count: 3 })
    expect(result.mostReliableSong).toEqual({ name: "Ghost", count: 2 })
  })

  it("breaks favorite-song ties by hits, then alphabetically", () => {
    const result = breakdown([
      {
        picks: [
          pick("REGULAR", "Sand", false),
          pick("REGULAR", "Ghost", true),
          pick("REGULAR", "Bathtub Gin", false),
        ],
      },
    ])
    expect(result.favoriteSong).toEqual({ name: "Ghost", count: 1 })

    const alpha = breakdown([
      {
        picks: [pick("REGULAR", "Sand", false), pick("REGULAR", "Fee", false)],
      },
    ])
    expect(alpha.favoriteSong).toEqual({ name: "Fee", count: 1 })
    expect(alpha.mostReliableSong).toBeNull()
  })

  it("counts an opener/encore played elsewhere as a song hit, not a slot hit", () => {
    const result = breakdown([
      {
        picks: [
          pick("OPENER", "Tweezer", true, POINTS.REGULAR),
          pick("ENCORE", "Slave", true, POINTS.ENCORE),
        ],
      },
    ])

    expect(result.opener).toEqual({ hits: 0, attempts: 1, rate: 0 })
    expect(result.encore).toEqual({ hits: 1, attempts: 1, rate: 100 })
    expect(result.bookendShows).toBe(0)
    expect(result.mostHitsInShow).toBe(2)
  })
})
