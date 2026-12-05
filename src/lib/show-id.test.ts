import { describe, it, expect } from "vitest"
import { isShowId } from "./show-id"

describe("isShowId", () => {
  it("accepts cuid-style ids", () => {
    expect(isShowId("cmh3x9k2a0001xyz")).toBe(true)
    expect(isShowId("does-not-exist")).toBe(true)
  })

  it("rejects non-strings, empty ids and anything with other characters", () => {
    expect(isShowId(undefined)).toBe(false)
    expect(isShowId(42)).toBe(false)
    expect(isShowId("")).toBe(false)
    expect(isShowId("abc\nFAKE LOG LINE")).toBe(false)
    expect(isShowId("a b")).toBe(false)
    expect(isShowId("x".repeat(65))).toBe(false)
  })
})
