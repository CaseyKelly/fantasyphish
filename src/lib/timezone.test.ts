import { describe, it, expect } from "vitest"
import {
  TIMEZONE_MAP,
  getTimezoneForLocation,
  getShowLockTime,
  isPastLockTime,
} from "./timezone"

describe("getTimezoneForLocation", () => {
  it("maps a known state code to its IANA timezone", () => {
    expect(getTimezoneForLocation("NY")).toBe("America/New_York")
  })

  it("uses Eastern for Indiana and Kentucky, where most of their venues are", () => {
    expect(getTimezoneForLocation("IN")).toBe("America/New_York")
    expect(getTimezoneForLocation("KY")).toBe("America/New_York")
    // Noblesville: 7 PM EDT, not 8
    expect(
      getShowLockTime(
        new Date("2026-08-07T00:00:00Z"),
        getTimezoneForLocation("IN")
      ).toISOString()
    ).toBe("2026-08-07T23:00:00.000Z")
  })

  it("is case-insensitive", () => {
    expect(getTimezoneForLocation("ny")).toBe("America/New_York")
    expect(getTimezoneForLocation("Ny")).toBe("America/New_York")
  })

  it("falls back to America/New_York for an unmapped code", () => {
    expect(getTimezoneForLocation("ZZ")).toBe("America/New_York")
  })

  it("maps every location to a timezone the runtime recognizes", () => {
    for (const timezone of Object.values(TIMEZONE_MAP)) {
      expect(
        () => new Intl.DateTimeFormat("en-US", { timeZone: timezone })
      ).not.toThrow()
    }
    expect(getTimezoneForLocation("HI")).toBe("Pacific/Honolulu")
  })

  it("falls back to America/New_York for missing input", () => {
    expect(getTimezoneForLocation(null)).toBe("America/New_York")
    expect(getTimezoneForLocation(undefined)).toBe("America/New_York")
    expect(getTimezoneForLocation("")).toBe("America/New_York")
  })
})

describe("getShowLockTime", () => {
  it("converts 7 PM Eastern to the correct UTC offset during standard time (EST, UTC-5)", () => {
    const showDate = new Date("2025-01-15T00:00:00Z")
    const lockTime = getShowLockTime(showDate, "America/New_York")
    expect(lockTime.toISOString()).toBe("2025-01-16T00:00:00.000Z")
  })

  it("converts 7 PM Eastern to the correct UTC offset during daylight time (EDT, UTC-4)", () => {
    const showDate = new Date("2025-07-04T00:00:00Z")
    const lockTime = getShowLockTime(showDate, "America/New_York")
    expect(lockTime.toISOString()).toBe("2025-07-04T23:00:00.000Z")
  })

  it("uses a constant UTC offset year-round for a zone with no DST (America/Phoenix)", () => {
    const winter = getShowLockTime(
      new Date("2025-01-15T00:00:00Z"),
      "America/Phoenix"
    )
    const summer = getShowLockTime(
      new Date("2025-07-04T00:00:00Z"),
      "America/Phoenix"
    )
    expect(winter.toISOString()).toBe("2025-01-16T02:00:00.000Z")
    expect(summer.toISOString()).toBe("2025-07-05T02:00:00.000Z")
  })

  it("uses the correct offset for a show the day before the US spring-forward transition (2025-03-09)", () => {
    const lockTime = getShowLockTime(
      new Date("2025-03-08T00:00:00Z"),
      "America/New_York"
    )
    expect(lockTime.toISOString()).toBe("2025-03-09T00:00:00.000Z")
  })

  it("uses the correct offset for a show on the US spring-forward transition day (2025-03-09)", () => {
    const lockTime = getShowLockTime(
      new Date("2025-03-09T00:00:00Z"),
      "America/New_York"
    )
    expect(lockTime.toISOString()).toBe("2025-03-09T23:00:00.000Z")
  })

  it("uses the correct offset for a show on the US fall-back transition day (2025-11-02)", () => {
    const lockTime = getShowLockTime(
      new Date("2025-11-02T00:00:00Z"),
      "America/New_York"
    )
    expect(lockTime.toISOString()).toBe("2025-11-03T00:00:00.000Z")
  })

  it("derives the show date from UTC components, ignoring the input Date's time-of-day", () => {
    const lockTime = getShowLockTime(
      new Date("2025-07-04T23:59:59Z"),
      "America/New_York"
    )
    expect(lockTime.toISOString()).toBe("2025-07-04T23:00:00.000Z")
  })
})

describe("isPastLockTime", () => {
  const lockTime = new Date("2025-07-04T23:00:00Z")

  it("is true from the lock time on", () => {
    expect(isPastLockTime(lockTime, lockTime)).toBe(true)
    expect(isPastLockTime(lockTime, new Date("2025-07-04T22:59:59Z"))).toBe(
      false
    )
  })

  it("accepts an ISO string, as sent to the browser", () => {
    expect(isPastLockTime(lockTime.toISOString(), lockTime)).toBe(true)
  })
})
