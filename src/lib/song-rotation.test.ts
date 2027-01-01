import { describe, expect, it } from "vitest"
import { rotationOf, showsAgo, songsInRotation } from "./song-rotation"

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
    [0, "inRotation"],
    [24, "inRotation"],
    [25, "rare"],
    [99, "rare"],
    [100, "bustOut"],
    [null, null],
  ])("puts a gap of %s in %s", (gap, rotation) => {
    expect(rotationOf(song(gap))).toBe(rotation)
  })

  it("counts a song played this run as in rotation, whatever its gap says", () => {
    expect(rotationOf(song(300, true))).toBe("inRotation")
    expect(rotationOf(song(null, true))).toBe("inRotation")
  })
})

describe("songsInRotation", () => {
  const songs = [300, 60, 3, 150, null, 30, 1].map((gap) => song(gap))
  const gaps = (rotation: Parameters<typeof songsInRotation>[1]) =>
    songsInRotation(songs, rotation).map((s) => s.gap)

  it("keeps the order given", () => {
    expect(gaps("inRotation")).toEqual([3, 1])
    expect(gaps("rare")).toEqual([60, 30])
  })

  it("lists the most recently played bust-outs first", () => {
    expect(gaps("bustOut")).toEqual([150, 300])
    expect(songs[0].gap).toBe(300)
  })
})
