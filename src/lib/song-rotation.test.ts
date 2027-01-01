import { describe, expect, it } from "vitest"
import { rotationOf, showsAgo, songsByRotation } from "./song-rotation"

const song = (gap: number | null, playedThisRun = false) => ({
  gap,
  playedThisRun,
})

describe("showsAgo", () => {
  it("counts the last show as 1 show ago", () => {
    expect(showsAgo(song(0))).toBe(1)
    expect(showsAgo(song(null))).toBeNull()
  })
})

describe("rotationOf", () => {
  it.each([
    [0, null],
    [24, null],
    [25, "rare"],
    [99, "rare"],
    [100, "bustOut"],
    [null, null],
  ])("puts a gap of %s in %s", (gap, rotation) => {
    expect(rotationOf(song(gap))).toBe(rotation)
  })

  it("never counts a song played this run, whatever its gap says", () => {
    expect(rotationOf(song(300, true))).toBeNull()
  })
})

describe("songsByRotation", () => {
  const songs = [300, 60, 3, 150, null, 30, 1].map((gap) => song(gap))
  const gaps = (rotation: Parameters<typeof songsByRotation>[1]) =>
    songsByRotation(songs, rotation).map((s) => s.gap)

  it("keeps the order given", () => {
    expect(gaps("rare")).toEqual([60, 30])
  })

  it("lists the most recently played bust-outs first", () => {
    expect(gaps("bustOut")).toEqual([150, 300])
    expect(songs[0].gap).toBe(300)
  })
})
