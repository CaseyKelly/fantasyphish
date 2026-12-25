import { describe, it, expect } from "vitest"
import { isNyeRun, newYearDuring } from "./nye-run"

const day = (date: string) => new Date(`${date}T00:00:00Z`)

describe("isNyeRun", () => {
  it.each(["2026-12-30", "2027-01-02"])(
    "is a tour starting on %s",
    (startDate) => {
      expect(isNyeRun({ startDate: day(startDate) })).toBe(true)
    }
  )

  it.each(["2025-12-28", "2026-12-29", "2027-01-03"])(
    "isn't a tour starting on %s",
    (startDate) => {
      expect(isNyeRun({ startDate: day(startDate) })).toBe(false)
    }
  )
})

describe("newYearDuring", () => {
  it("is midnight in New York for the New Year's Eve show", () => {
    const newYear = newYearDuring({ showDate: day("2026-12-31") })
    expect(
      newYear?.toLocaleString("en-US", { timeZone: "America/New_York" })
    ).toBe("1/1/2027, 12:00:00 AM")
  })

  it("is null for the run's other nights", () => {
    expect(newYearDuring({ showDate: day("2026-12-30") })).toBeNull()
    expect(newYearDuring({ showDate: day("2027-01-01") })).toBeNull()
  })
})
