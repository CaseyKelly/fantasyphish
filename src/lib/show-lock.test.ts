import { describe, it, expect, vi } from "vitest"
import {
  clockShowStatus,
  computeLockTime,
  hasLockTimePassed,
  hasStarted,
  isShowLocked,
  lockTimeAheadWhere,
  lockTimePassedWhere,
  type LockableShow,
} from "./show-lock"

// 7 PM in New York on July 4
const SEVEN_PM = new Date("2025-07-04T23:00:00Z")
const BEFORE_SHOW_DAY = new Date("2025-07-04T03:59:00Z") // July 3, 11:59 PM
const SHOW_DAY = new Date("2025-07-04T16:00:00Z") // July 4, noon

function show(overrides: Partial<LockableShow> = {}): LockableShow {
  return {
    showDate: new Date("2025-07-04T00:00:00Z"),
    timezone: "America/New_York",
    state: "NY",
    lockTime: SEVEN_PM,
    setlistJson: null,
    ...overrides,
  }
}

const noSetlist = () => vi.fn().mockResolvedValue(null)
const setlist = () => vi.fn().mockResolvedValue({ songs: [{ song: "Fee" }] })

describe("computeLockTime", () => {
  const schedule = { ...show(), lockTimeOverride: null }

  it("is 7 PM in the stored timezone", () => {
    expect(
      computeLockTime({ ...schedule, timezone: "America/Denver" })
    ).toEqual(new Date("2025-07-05T01:00:00Z"))
  })

  it("falls back to the state's timezone", () => {
    expect(
      computeLockTime({ ...schedule, timezone: null, state: "CO" })
    ).toEqual(new Date("2025-07-05T01:00:00Z"))
  })

  it.each(["2025-07-04T20:00:00Z", "2025-07-05T02:00:00Z"])(
    "prefers an override, earlier or later (%s)",
    (time) => {
      const lockTimeOverride = new Date(time)
      expect(computeLockTime({ ...schedule, lockTimeOverride })).toEqual(
        lockTimeOverride
      )
    }
  )
})

describe("lock time", () => {
  it("has passed at the lock time, not before", () => {
    expect(hasLockTimePassed(show(), SEVEN_PM)).toBe(true)
    expect(hasLockTimePassed(show(), new Date(SEVEN_PM.getTime() - 1))).toBe(
      false
    )
  })

  it("hasn't passed just because the show started early", () => {
    expect(
      hasLockTimePassed(show({ setlistJson: { songs: ["Fee"] } }), SHOW_DAY)
    ).toBe(false)
  })
})

describe("isShowLocked", () => {
  it("locks at an override earlier than 7 PM", async () => {
    const early = show({ lockTime: new Date("2025-07-04T15:00:00Z") })
    const findSetlist = noSetlist()
    expect(await isShowLocked(early, { now: SHOW_DAY, findSetlist })).toBe(true)
    expect(findSetlist).not.toHaveBeenCalled()
  })

  it("stays open past 7 PM with a later override", async () => {
    const late = show({ lockTime: new Date("2025-07-05T02:00:00Z") })
    const now = new Date("2025-07-05T00:00:00Z")
    expect(await isShowLocked(late, { now, findSetlist: noSetlist() })).toBe(
      false
    )
  })

  it("locks when the setlist starts before the lock time", async () => {
    const findSetlist = setlist()
    expect(await isShowLocked(show(), { now: SHOW_DAY, findSetlist })).toBe(
      true
    )
    expect(findSetlist).toHaveBeenCalledWith("2025-07-04")
  })

  it("locks on a saved setlist without calling phish.net", async () => {
    const findSetlist = noSetlist()
    const started = show({ setlistJson: { songs: ["Fee"] } })
    expect(await isShowLocked(started, { now: SHOW_DAY, findSetlist })).toBe(
      true
    )
    expect(findSetlist).not.toHaveBeenCalled()
  })

  it("ignores a saved setlist with no songs", async () => {
    const empty = show({ setlistJson: { songs: [] } })
    expect(
      await isShowLocked(empty, { now: SHOW_DAY, findSetlist: noSetlist() })
    ).toBe(false)
  })

  it("stays open when phish.net has nothing or is down", async () => {
    // getSetlist returns null for both
    expect(
      await isShowLocked(show(), { now: SHOW_DAY, findSetlist: noSetlist() })
    ).toBe(false)
  })

  it("doesn't call phish.net before the show date at the venue", async () => {
    const findSetlist = setlist()
    expect(
      await isShowLocked(show(), { now: BEFORE_SHOW_DAY, findSetlist })
    ).toBe(false)
    expect(findSetlist).not.toHaveBeenCalled()
  })
})

describe("hasStarted", () => {
  it("still looks up the setlist after the lock time", async () => {
    const now = new Date(SEVEN_PM.getTime() + 60_000)
    expect(await hasStarted(show(), { now, findSetlist: setlist() })).toBe(true)
    expect(await hasStarted(show(), { now, findSetlist: noSetlist() })).toBe(
      false
    )
  })
})

describe("query fragments", () => {
  it("match shows by whether the lock time has passed", () => {
    expect(lockTimePassedWhere(SHOW_DAY)).toEqual({
      lockTime: { lte: SHOW_DAY },
    })
    expect(lockTimeAheadWhere(SHOW_DAY)).toEqual({
      lockTime: { gt: SHOW_DAY },
    })
  })
})

describe("clockShowStatus", () => {
  const lockTime = new Date("2025-07-04T23:00:00Z")
  const show = { lockTime, isComplete: false, setlistJson: null }

  it("locks by the clock alone, never asking phish.net", () => {
    expect(clockShowStatus(show, new Date("2025-07-04T22:59:59Z"))).toBe("open")
    expect(clockShowStatus(show, lockTime)).toBe("locked")
  })

  it("is live with a saved song and final once complete", () => {
    const setlistJson = { songs: [{ song: "Tweezer", set: "1", position: 1 }] }
    expect(clockShowStatus({ ...show, setlistJson }, lockTime)).toBe("live")
    expect(clockShowStatus({ ...show, isComplete: true }, lockTime)).toBe(
      "final"
    )
  })
})
