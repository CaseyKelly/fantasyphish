import { describe, it, expect } from "vitest"
import {
  FIELD_HEIGHT,
  JAM_VEHICLES,
  MARKER_RADIUS,
  MARKER_X,
  MAX_JAM_SECONDS,
  SONGS_PER_SET,
  TYPE_II_JAM_SECONDS,
  createGroove,
  formatJamTime,
  grooveAt,
  grooveColor,
  jamLabel,
  jamMultiplier,
  jamRate,
  bankedSeconds,
  pickSetlist,
  scrollSpeed,
  startSong,
  stepSong,
  type Groove,
  type Song,
} from "./jam-game"

const DT = 1 / 60
const FLAT: Groove = { phaseA: 0, phaseB: 0 }

function seeded(seed: number): () => number {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
}

function play(song: Song, groove: Groove, holding: boolean, seconds: number) {
  for (let t = 0; t < seconds; t += DT) stepSong(song, groove, holding, DT)
}

/**
 * A player with perfect timing: steers at where the groove's middle will be
 * a moment from now. Plays until the jam wrecks or `seconds` are up.
 */
function playWell(
  groove: Groove,
  seconds: number,
  song: Song = startSong()
): Song {
  const look = 0.12
  while (!song.wrecked && song.elapsed < seconds) {
    const ahead = scrollSpeed(song.elapsed) * look
    const target = grooveAt(groove, song.distance + MARKER_X + ahead).center
    stepSong(song, groove, song.y + song.velocity * look > target, DT)
  }
  return song
}

describe("formatJamTime", () => {
  it("shows jam seconds as a track time", () => {
    expect(formatJamTime(0)).toBe("0:00")
    expect(formatJamTime(59.9)).toBe("0:59")
    expect(formatJamTime(65)).toBe("1:05")
    expect(formatJamTime(1122)).toBe("18:42")
    expect(formatJamTime(4500)).toBe("75:00")
    expect(formatJamTime(-3)).toBe("0:00")
  })
})

describe("jamLabel", () => {
  it("names a jam by its length", () => {
    expect(jamLabel(0)).toBe("Ripcord")
    expect(jamLabel(179)).toBe("Ripcord")
    expect(jamLabel(180)).toBe("Type I")
    expect(jamLabel(599)).toBe("Type I")
    expect(jamLabel(600)).toBe("Deep")
    expect(jamLabel(TYPE_II_JAM_SECONDS - 1)).toBe("Deep")
    expect(jamLabel(TYPE_II_JAM_SECONDS)).toBe("Type II")
  })
})

describe("pickSetlist", () => {
  it("picks a set's songs without repeats", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const songs = pickSetlist(seeded(seed))
      expect(songs).toHaveLength(SONGS_PER_SET)
      expect(new Set(songs).size).toBe(SONGS_PER_SET)
      for (const song of songs) expect(JAM_VEHICLES).toContain(song)
    }
  })

  it("copes with a random source that returns its extremes", () => {
    expect(pickSetlist(() => 0)).toEqual(JAM_VEHICLES.slice(0, SONGS_PER_SET))
    expect(pickSetlist(() => 1)).toHaveLength(SONGS_PER_SET)
  })

  it("never returns more songs than there are", () => {
    expect(pickSetlist(seeded(3), 100)).toHaveLength(JAM_VEHICLES.length)
  })
})

describe("the groove", () => {
  it("starts flat and wide, then swings and narrows", () => {
    const groove = createGroove(seeded(7))
    const start = grooveAt(groove, 0)
    expect(start.center).toBe(FIELD_HEIGHT / 2)
    expect(start.half).toBe(70)
    // Distances before the start count as the start
    expect(grooveAt(groove, -50)).toEqual(start)
    expect(grooveAt(groove, 2000).half).toBeLessThan(start.half)
    expect(grooveAt(groove, 50_000).half).toBe(30)
  })

  it("always stays inside the field", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const groove = createGroove(seeded(seed))
      for (let distance = 0; distance < 20_000; distance += 37) {
        const { center, half } = grooveAt(groove, distance)
        expect(center - half).toBeGreaterThan(0)
        expect(center + half).toBeLessThan(FIELD_HEIGHT)
      }
    }
  })

  it("goes from blue through red to gold as the jam deepens", () => {
    expect(grooveColor(0)).toEqual([88, 140, 168])
    expect(grooveColor(5)).toEqual([141, 99, 113])
    expect(grooveColor(10)).toEqual([194, 58, 58])
    expect(grooveColor(15)).toEqual([219, 128, 62])
    expect(grooveColor(20)).toEqual([244, 197, 66])
    expect(grooveColor(45)).toEqual([244, 197, 66])
  })

  it("speeds up and pays more the deeper the jam goes", () => {
    expect(scrollSpeed(20)).toBeGreaterThan(scrollSpeed(0))
    expect(jamRate(20)).toBeGreaterThan(jamRate(0))
    expect(jamMultiplier(0)).toBe(1)
    expect(jamMultiplier(10)).toBe(4)
  })
})

describe("stepSong", () => {
  it("lifts the marker while holding and drops it on release", () => {
    const song = startSong()
    play(song, FLAT, true, 0.2)
    expect(song.y).toBeLessThan(FIELD_HEIGHT / 2)
    expect(song.velocity).toBeLessThan(0)
    play(song, FLAT, false, 0.6)
    expect(song.velocity).toBeGreaterThan(0)
  })

  it("stops the marker at the top and bottom of the field", () => {
    const song = startSong()
    play(song, FLAT, true, 1.2)
    expect(song.y).toBe(MARKER_RADIUS)
    expect(song.velocity).toBe(0)
    const falling = startSong()
    play(falling, FLAT, false, 1.2)
    expect(falling.y).toBe(FIELD_HEIGHT - MARKER_RADIUS)
    expect(falling.velocity).toBe(0)
  })

  it("adds jam time only in the groove", () => {
    const song = startSong()
    play(song, FLAT, true, 0.1)
    expect(song.inGroove).toBe(true)
    expect(song.jamSeconds).toBeGreaterThan(0)
    // Held all the way to the ceiling: out of the groove, the clock stops
    play(song, FLAT, true, 1)
    expect(song.inGroove).toBe(false)
    const stopped = song.jamSeconds
    stepSong(song, FLAT, true, DT)
    expect(song.jamSeconds).toBe(stopped)
  })

  it("can't wreck during the count-in, then wrecks after 0.9s out", () => {
    const song = startSong()
    play(song, FLAT, false, 1.45)
    expect(song.inGroove).toBe(false)
    expect(song.wreck).toBe(0)
    play(song, FLAT, false, 0.8)
    expect(song.wreck).toBeGreaterThan(0.5)
    expect(song.wrecked).toBe(false)
    play(song, FLAT, false, 0.3)
    expect(song.wrecked).toBe(true)
    // A wrecked jam banks half of what it had
    expect(bankedSeconds(song)).toBe(Math.floor(song.jamSeconds / 2))
    expect(bankedSeconds({ ...song, jamSeconds: 755 })).toBe(377)

    // A wrecked jam is over
    const elapsed = song.elapsed
    stepSong(song, FLAT, true, DT)
    expect(song.elapsed).toBe(elapsed)
  })

  it("shakes off a wobble once the marker is back in the groove", () => {
    const groove = createGroove(seeded(11))
    const song = playWell(groove, 3)
    song.wreck = 0.5
    playWell(groove, 4, song)
    expect(song.wreck).toBeCloseTo(0.1, 1)
    playWell(groove, 6, song)
    expect(song.wreck).toBe(0)
    expect(song.wrecked).toBe(false)
  })

  it("banks whole jam seconds when landed", () => {
    const song = startSong()
    song.jamSeconds = 754.9
    expect(bankedSeconds(song)).toBe(754)
  })
})

describe("difficulty", () => {
  const grooves = Array.from({ length: 25 }, (_, i) =>
    createGroove(seeded(i + 1))
  )

  it("is always playable long enough to land a 20-minute jam", () => {
    for (const groove of grooves) {
      const song = playWell(groove, 25)
      expect(song.wrecked).toBe(false)
      expect(song.jamSeconds).toBeGreaterThan(TYPE_II_JAM_SECONDS)
    }
  })

  it("ends every jam before it outgrows what the server accepts", () => {
    for (const groove of grooves) {
      const song = playWell(groove, 120)
      expect(song.wrecked).toBe(true)
      expect(song.jamSeconds).toBeLessThan(MAX_JAM_SECONDS)
    }
  })
})
