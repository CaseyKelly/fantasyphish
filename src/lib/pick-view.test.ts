import { describe, it, expect } from "vitest"
import {
  isPlayedElsewhere,
  pickRows,
  pickView,
  type ViewablePick,
} from "./pick-view"

function pick(
  id: string,
  pickType: ViewablePick["pickType"],
  songName: string,
  scored: Partial<
    Pick<ViewablePick, "openerSet" | "wasPlayed" | "pointsEarned">
  > = {}
): ViewablePick {
  return {
    id,
    pickType,
    openerSet: null,
    wasPlayed: null,
    pointsEarned: null,
    song: { name: songName },
    ...scored,
  }
}

function view(picks: ViewablePick[], setCount = 2, totalPoints = 0) {
  return pickView({ totalPoints, picks }, { setCount })
}

describe("pickView outcomes", () => {
  it("reads pending, missed and played from what scoring stored", () => {
    const { regulars } = view([
      pick("a", "REGULAR", "Antelope"),
      pick("b", "REGULAR", "Bouncing", { wasPlayed: false, pointsEarned: 0 }),
      pick("c", "REGULAR", "Carini", { wasPlayed: true, pointsEarned: 1 }),
    ])
    expect(regulars.map((r) => [r.outcome, r.points])).toEqual([
      ["pending", 0],
      ["missed", 0],
      ["played", 1],
    ])
  })

  it("makes an opener or encore pick in its slot a slot hit", () => {
    const { openers, encore } = view([
      pick("o1", "OPENER", "Tweezer", {
        openerSet: 1,
        wasPlayed: true,
        pointsEarned: 3,
      }),
      pick("e", "ENCORE", "Loving Cup", { wasPlayed: true, pointsEarned: 3 }),
    ])
    expect(openers[0]).toMatchObject({ outcome: "slotHit", points: 3 })
    expect(encore).toMatchObject({ outcome: "slotHit", points: 3 })
  })

  it("makes an opener or encore pick played outside its slot played, for 1 point", () => {
    const { openers, encore } = view([
      pick("o1", "OPENER", "Tweezer", {
        openerSet: 1,
        wasPlayed: true,
        pointsEarned: 1,
      }),
      pick("e", "ENCORE", "Loving Cup", { wasPlayed: true, pointsEarned: 1 }),
    ])
    expect(openers[0]).toMatchObject({ outcome: "played", points: 1 })
    expect(encore).toMatchObject({ outcome: "played", points: 1 })
  })

  it("never makes a regular pick a slot hit", () => {
    const { regulars } = view([
      pick("r", "REGULAR", "Tweezer", { wasPlayed: true, pointsEarned: 1 }),
    ])
    expect(regulars[0].outcome).toBe("played")
  })

  it("counts a pick with no stored points as 0", () => {
    const { encore } = view([pick("e", "ENCORE", "Loving Cup")])
    expect(encore?.points).toBe(0)
  })
})

describe("pickView labels and order", () => {
  it("labels each opener by its set on a multi-set show", () => {
    const { openers } = view(
      [
        pick("o3", "OPENER", "Sand", { openerSet: 3 }),
        pick("o1", "OPENER", "Tweezer", { openerSet: 1 }),
        pick("o2", "OPENER", "Carini", { openerSet: 2 }),
      ],
      3
    )
    expect(openers.map((o) => [o.id, o.label])).toEqual([
      ["o1", "Set 1 Opener"],
      ["o2", "Set 2 Opener"],
      ["o3", "Set 3 Opener"],
    ])
  })

  it("just says Opener on a one-set show", () => {
    const { openers } = view(
      [pick("o1", "OPENER", "Tweezer", { openerSet: 1 })],
      1
    )
    expect(openers[0].label).toBe("Opener")
  })

  it("treats an opener pick made before set openers existed as the set 1 opener", () => {
    const { openers } = view([
      pick("o2", "OPENER", "Carini", { openerSet: 2 }),
      pick("legacy", "OPENER", "Tweezer"),
    ])
    expect(openers.map((o) => [o.id, o.label])).toEqual([
      ["legacy", "Set 1 Opener"],
      ["o2", "Set 2 Opener"],
    ])
  })

  it("labels the encore and regular picks, with regular picks by song name", () => {
    const { encore, regulars } = view([
      pick("r2", "REGULAR", "Harry Hood"),
      pick("e", "ENCORE", "Loving Cup"),
      pick("r1", "REGULAR", "Bathtub Gin"),
      pick("r3", "REGULAR", "You Enjoy Myself"),
    ])
    expect(encore).toMatchObject({ id: "e", label: "Encore" })
    expect(regulars.map((r) => [r.songName, r.label])).toEqual([
      ["Bathtub Gin", "Regular"],
      ["Harry Hood", "Regular"],
      ["You Enjoy Myself", "Regular"],
    ])
  })

  it("has no encore row when there's no encore pick", () => {
    expect(view([pick("r", "REGULAR", "Fee")]).encore).toBeNull()
  })
})

describe("pickView totals", () => {
  it("carries the submission's stored total, null until it's scored", () => {
    expect(view([], 2, 7).totalPoints).toBe(7)
    expect(pickView({ totalPoints: null, picks: [] }, { setCount: 2 })).toEqual(
      { openers: [], encore: null, regulars: [], totalPoints: null }
    )
  })
})

describe("pickRows", () => {
  it("lists openers, then the encore, then regular picks", () => {
    const rows = pickRows(
      view([
        pick("r", "REGULAR", "Fee"),
        pick("e", "ENCORE", "Harpua"),
        pick("o", "OPENER", "Tweezer", { openerSet: 1 }),
      ])
    )
    expect(rows.map((row) => row.id)).toEqual(["o", "e", "r"])
    expect(pickRows(view([pick("r", "REGULAR", "Fee")]))).toHaveLength(1)
  })
})

describe("isPlayedElsewhere", () => {
  it("is true only for a slot pick that was played without a slot hit", () => {
    expect(isPlayedElsewhere("played", true)).toBe(true)
    expect(isPlayedElsewhere("played", false)).toBe(false)
    expect(isPlayedElsewhere("slotHit", true)).toBe(false)
    expect(isPlayedElsewhere("missed", true)).toBe(false)
    expect(isPlayedElsewhere("pending", true)).toBe(false)
  })
})
