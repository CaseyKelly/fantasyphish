import { describe, it, expect } from "vitest"
import {
  ENCORE_FINAL_DELAY_MS,
  NO_ENCORE_FINAL_DELAY_MS,
  finalAt,
  hasEncore,
  isPastSetlistWait,
  isReadyToFinalize,
  nextLastSongAt,
  setlistWaitCutoff,
} from "./show-state"
import type { PhishNetSetlist } from "./phishnet"

const NOW = new Date("2025-07-05T03:00:00Z")

function setlist(...songs: Array<[string, string]>): PhishNetSetlist {
  return {
    songs: songs.map(([song, set], i) => ({ song, set, position: i + 1 })),
  } as unknown as PhishNetSetlist
}

const ago = (ms: number) => new Date(NOW.getTime() - ms)

describe("hasEncore", () => {
  it("is false with no setlist, no songs, or no encore yet", () => {
    expect(hasEncore(null)).toBe(false)
    expect(hasEncore(setlist())).toBe(false)
    expect(hasEncore(setlist(["Tweezer", "2"]))).toBe(false)
  })

  it("is true once an encore song is in the setlist", () => {
    expect(hasEncore(setlist(["Tweezer", "1"], ["Harpua", "e"]))).toBe(true)
    expect(hasEncore(setlist(["Harpua", "E"]))).toBe(true)
  })

  it("reads a saved setlist and ignores anything without a song list", () => {
    expect(hasEncore({ songs: [{ set: "e" }] })).toBe(true)
    expect(hasEncore({})).toBe(false)
    expect(hasEncore("not a setlist")).toBe(false)
  })
})

describe("finalAt", () => {
  it("waits an hour after an encore and three hours without one", () => {
    expect(ENCORE_FINAL_DELAY_MS).toBe(60 * 60 * 1000)
    expect(NO_ENCORE_FINAL_DELAY_MS).toBe(3 * 60 * 60 * 1000)
  })

  it("has no final time before the first song", () => {
    expect(finalAt({ lastSongAt: null, hasEncore: true })).toBeNull()
  })

  it("counts from the last song", () => {
    expect(finalAt({ lastSongAt: NOW, hasEncore: true })).toEqual(
      new Date("2025-07-05T04:00:00Z")
    )
    expect(finalAt({ lastSongAt: NOW, hasEncore: false })).toEqual(
      new Date("2025-07-05T06:00:00Z")
    )
  })
})

describe("isReadyToFinalize", () => {
  it("is false before the first song", () => {
    expect(isReadyToFinalize({ lastSongAt: null, hasEncore: true }, NOW)).toBe(
      false
    )
  })

  it("is true once the delay has passed since the last song", () => {
    const encore = (ms: number) =>
      isReadyToFinalize({ lastSongAt: ago(ms), hasEncore: true }, NOW)
    expect(encore(ENCORE_FINAL_DELAY_MS - 1)).toBe(false)
    expect(encore(ENCORE_FINAL_DELAY_MS)).toBe(true)

    const noEncore = (ms: number) =>
      isReadyToFinalize({ lastSongAt: ago(ms), hasEncore: false }, NOW)
    expect(noEncore(ENCORE_FINAL_DELAY_MS)).toBe(false)
    expect(noEncore(NO_ENCORE_FINAL_DELAY_MS)).toBe(true)
  })
})

describe("nextLastSongAt", () => {
  const saved = setlist(["Tweezer", "1"], ["Fee", "1"])
  const earlier = ago(30 * 60 * 1000)

  it("starts when the first songs appear", () => {
    expect(
      nextLastSongAt({ setlistJson: null, lastSongAt: null }, saved, NOW)
    ).toEqual(NOW)
  })

  it("stays unset while the setlist has no songs", () => {
    expect(
      nextLastSongAt({ setlistJson: null, lastSongAt: null }, setlist(), NOW)
    ).toBeNull()
  })

  it("keeps the time while the songs are unchanged", () => {
    const show = { setlistJson: saved as never, lastSongAt: earlier }
    expect(nextLastSongAt(show, saved, NOW)).toEqual(earlier)
  })

  it("restarts when a song is added or corrected", () => {
    const show = { setlistJson: saved as never, lastSongAt: earlier }
    const added = setlist(["Tweezer", "1"], ["Fee", "1"], ["Harpua", "e"])
    const corrected = setlist(["Tweezer", "1"], ["Fluffhead", "1"])
    expect(nextLastSongAt(show, added, NOW)).toEqual(NOW)
    expect(nextLastSongAt(show, corrected, NOW)).toEqual(NOW)
  })

  it("restarts when there was no saved setlist to compare against", () => {
    const show = { setlistJson: null, lastSongAt: earlier }
    expect(nextLastSongAt(show, saved, NOW)).toEqual(NOW)
  })

  it("starts now for a live show that has songs but no time recorded", () => {
    const show = { setlistJson: saved as never, lastSongAt: null }
    expect(nextLastSongAt(show, saved, NOW)).toEqual(NOW)
  })
})

describe("setlist wait", () => {
  it("gives up 24 hours after lock", () => {
    expect(setlistWaitCutoff(NOW)).toEqual(new Date("2025-07-04T03:00:00Z"))
  })

  it("only applies to shows with no setlist", () => {
    const longAgo = new Date("2025-07-03T23:00:00Z")
    const recent = new Date("2025-07-04T23:00:00Z")
    expect(
      isPastSetlistWait({ lockTime: longAgo, hasSetlist: false }, NOW)
    ).toBe(true)
    expect(
      isPastSetlistWait({ lockTime: longAgo, hasSetlist: true }, NOW)
    ).toBe(false)
    expect(
      isPastSetlistWait({ lockTime: recent, hasSetlist: false }, NOW)
    ).toBe(false)
  })
})
