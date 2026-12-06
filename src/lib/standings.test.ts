import { describe, it, expect } from "vitest"
import { isOnPodium, rankStandings, standingsFrom } from "./standings"

describe("rankStandings", () => {
  it("shares a rank on ties and skips past them (1, 1, 3)", () => {
    const ranked = rankStandings([
      { name: "c", totalPoints: 4 },
      { name: "a", totalPoints: 9 },
      { name: "b", totalPoints: 9 },
      { name: "d", totalPoints: 2 },
    ])
    expect(ranked.map((e) => [e.name, e.rank])).toEqual([
      ["a", 1],
      ["b", 1],
      ["c", 3],
      ["d", 4],
    ])
  })

  it("does not reorder the input", () => {
    const entries = [{ totalPoints: 1 }, { totalPoints: 5 }]
    rankStandings(entries)
    expect(entries.map((e) => e.totalPoints)).toEqual([1, 5])
  })

  it("returns an empty list for no entries", () => {
    expect(rankStandings([])).toEqual([])
  })
})

describe("isOnPodium", () => {
  it("includes everyone ranked 1 to 3, so ties can put more than three there", () => {
    const ranked = rankStandings(
      [10, 8, 8, 8, 5].map((totalPoints) => ({ totalPoints }))
    )
    expect(ranked.filter(isOnPodium).map((e) => e.rank)).toEqual([1, 2, 2, 2])
  })
})

describe("standingsFrom", () => {
  const NOW = new Date("2025-07-05T03:00:00Z")
  const locked = { lockTime: new Date("2025-07-04T23:00:00Z") }
  const open = { lockTime: new Date("2025-07-06T23:00:00Z") }
  const sub = (
    totalPoints: number | null,
    show = locked,
    isScored = true
  ): {
    isScored: boolean
    totalPoints: number | null
    show: { lockTime: Date }
    picks: { wasPlayed: boolean | null }[]
  } => ({ isScored, totalPoints, show, picks: [] })

  it("totals and ranks each player, keeping their other fields and dropping submissions", () => {
    const standings = standingsFrom(
      [
        { userId: "bob", submissions: [sub(7)] },
        { userId: "alice", submissions: [sub(5), sub(4)] },
        { userId: "carol", submissions: [sub(null)] },
      ],
      NOW
    )
    expect(standings).toEqual([
      {
        userId: "alice",
        totalPoints: 9,
        showsPlayed: 2,
        avgPoints: 4.5,
        rank: 1,
      },
      { userId: "bob", totalPoints: 7, showsPlayed: 1, avgPoints: 7, rank: 2 },
      {
        userId: "carol",
        totalPoints: 0,
        showsPlayed: 1,
        avgPoints: 0,
        rank: 3,
      },
    ])
  })

  it("leaves out submissions that aren't counted, whatever the query let through", () => {
    const [alice] = standingsFrom(
      [{ userId: "alice", submissions: [sub(5), sub(3, open, false)] }],
      NOW
    )
    expect(alice).toMatchObject({ totalPoints: 5, showsPlayed: 1 })
  })
})
