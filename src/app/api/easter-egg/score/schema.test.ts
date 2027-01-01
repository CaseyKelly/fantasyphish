import { describe, it, expect } from "vitest"
import { submitScoreSchema } from "./schema"

const valid = (set: unknown) => submitScoreSchema.safeParse(set).success

describe("submitScoreSchema", () => {
  it("accepts a set with nothing landed", () => {
    expect(valid({ score: 0, longestJam: 0 })).toBe(true)
  })

  it("accepts five two-hour jams and nothing longer", () => {
    expect(valid({ score: 36_000, longestJam: 7_200 })).toBe(true)
    expect(valid({ score: 36_001, longestJam: 7_200 })).toBe(false)
    expect(valid({ score: 36_000, longestJam: 7_201 })).toBe(false)
  })

  it("rejects negative and fractional times", () => {
    expect(valid({ score: -1, longestJam: 0 })).toBe(false)
    expect(valid({ score: 10, longestJam: -1 })).toBe(false)
    expect(valid({ score: 50.5, longestJam: 10 })).toBe(false)
    expect(valid({ score: 50, longestJam: 10.5 })).toBe(false)
  })

  it("rejects a longest jam longer than the set, or a missing one", () => {
    expect(valid({ score: 100, longestJam: 101 })).toBe(false)
    expect(valid({ score: 100 })).toBe(false)
  })
})
