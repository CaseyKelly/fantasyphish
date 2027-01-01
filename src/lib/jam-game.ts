/**
 * Stretch the Jam, the hidden game: the rules and nothing else.
 *
 * A run is a set of songs. In each one the player holds to lift a marker and
 * lets go to drop it, keeping it inside a groove that scrolls past, drifts
 * further and narrows the longer the jam goes. Time in the groove adds to the
 * jam clock, faster the deeper it gets. The player can land the jam at any
 * moment to bank its time, or lose all of it by staying out of the groove too
 * long (a trainwreck).
 *
 * No DOM or server imports: the component draws this and the tests play it.
 */

export const FIELD_WIDTH = 360
export const FIELD_HEIGHT = 400
/** Where the marker sits across the field; the groove scrolls under it. */
export const MARKER_X = 96
export const MARKER_RADIUS = 11

export const SONGS_PER_SET = 5

/** Jam seconds to land in one song for the Type II achievement. */
export const TYPE_II_JAM_SECONDS = 20 * 60

/** The longest jam the server accepts for one song. */
export const MAX_JAM_SECONDS = 2 * 60 * 60

const LIFT = 850
const GRAVITY = 800
const MAX_SPEED = 330

/** Seconds out of the groove, in one go, that wreck a jam. */
const WRECK_SECONDS = 0.9
/** Seconds back in the groove to shake all of that off. */
const RECOVER_SECONDS = 2.5
/** Seconds at the start of a jam when nothing can wreck it. */
const COUNT_IN_SECONDS = 1.5

/** Songs Phish stretches out; a set draws from these. */
export const JAM_VEHICLES = [
  "Tweezer",
  "Ghost",
  "Down with Disease",
  "Simple",
  "Carini",
  "Chalk Dust Torture",
  "Light",
  "Piper",
  "Bathtub Gin",
  "Sand",
  "Drowned",
  "Golden Age",
  "Ruby Waves",
  "Mike's Song",
  "Runaway Jim",
  "Split Open and Melt",
] as const

/** One song's groove: the same shape every time for the same phases. */
export interface Groove {
  phaseA: number
  phaseB: number
}

export interface Song {
  /** Seconds since the jam started. */
  elapsed: number
  /** How far the groove has scrolled. */
  distance: number
  y: number
  velocity: number
  jamSeconds: number
  /** 0 when locked in, 1 when the jam has fallen apart. */
  wreck: number
  inGroove: boolean
  wrecked: boolean
}

export function createGroove(random: () => number = Math.random): Groove {
  return {
    phaseA: random() * Math.PI * 2,
    phaseB: random() * Math.PI * 2,
  }
}

/** The songs for one set, no repeats. */
export function pickSetlist(
  random: () => number = Math.random,
  count: number = SONGS_PER_SET
): string[] {
  const pool: string[] = [...JAM_VEHICLES]
  const songs: string[] = []
  while (songs.length < count && pool.length > 0) {
    const index = Math.min(Math.floor(random() * pool.length), pool.length - 1)
    songs.push(pool.splice(index, 1)[0])
  }
  return songs
}

/**
 * How fast the groove scrolls, by seconds into the jam. It speeds up faster
 * and faster, so no jam lasts much past half a minute.
 */
export function scrollSpeed(elapsed: number): number {
  return 120 + elapsed * 4 + elapsed * elapsed * 0.05
}

/** Jam seconds earned per second in the groove: it pays to go deep. */
export function jamRate(elapsed: number): number {
  return 20 + elapsed * 6
}

/** The multiplier players see, 1x at the start of a jam. */
export function jamMultiplier(elapsed: number): number {
  return jamRate(elapsed) / jamRate(0)
}

/** The groove's middle and half its height at a point along its length. */
export function grooveAt(
  groove: Groove,
  distance: number
): { center: number; half: number } {
  const d = Math.max(distance, 0)
  const half = Math.max(70 - d * 0.008, 30)
  // Flat to begin with, so every jam starts easy
  const swing = Math.min(d * 0.045, 118)
  const wave =
    0.65 * Math.sin(d * 0.0066 + groove.phaseA) +
    0.35 * Math.sin(d * 0.0149 + groove.phaseB)
  const middle = FIELD_HEIGHT / 2
  const reach = middle - half - 6
  const center = middle + Math.max(Math.min(swing * wave, reach), -reach)
  return { center, half }
}

type Rgb = [number, number, number]

/** The groove's color by seconds into the jam, as [seconds, color] stops. */
const GROOVE_COLORS: [number, Rgb][] = [
  [0, [88, 140, 168]],
  [10, [194, 58, 58]],
  [20, [244, 197, 66]],
]

/** Cool at the start of a jam, red as it deepens, gold past that. */
export function grooveColor(elapsed: number): Rgb {
  for (let i = 1; i < GROOVE_COLORS.length; i++) {
    const [to, toColor] = GROOVE_COLORS[i]
    if (elapsed <= to) {
      const [from, fromColor] = GROOVE_COLORS[i - 1]
      const mix = Math.max(elapsed - from, 0) / (to - from)
      return fromColor.map((channel, c) =>
        Math.round(channel + (toColor[c] - channel) * mix)
      ) as Rgb
    }
  }
  return GROOVE_COLORS[GROOVE_COLORS.length - 1][1]
}

export function startSong(): Song {
  return {
    elapsed: 0,
    distance: 0,
    y: FIELD_HEIGHT / 2,
    velocity: 0,
    jamSeconds: 0,
    wreck: 0,
    inGroove: true,
    wrecked: false,
  }
}

/** Move a jam on by `dt` seconds. Changes and returns the same song. */
export function stepSong(
  song: Song,
  groove: Groove,
  holding: boolean,
  dt: number
): Song {
  if (song.wrecked) return song

  song.velocity += (holding ? -LIFT : GRAVITY) * dt
  song.velocity = Math.max(Math.min(song.velocity, MAX_SPEED), -MAX_SPEED)
  song.y += song.velocity * dt
  if (song.y < MARKER_RADIUS) {
    song.y = MARKER_RADIUS
    song.velocity = 0
  } else if (song.y > FIELD_HEIGHT - MARKER_RADIUS) {
    song.y = FIELD_HEIGHT - MARKER_RADIUS
    song.velocity = 0
  }

  song.distance += scrollSpeed(song.elapsed) * dt
  const { center, half } = grooveAt(groove, song.distance + MARKER_X)
  song.inGroove = Math.abs(song.y - center) <= half

  if (song.inGroove) {
    song.jamSeconds += jamRate(song.elapsed) * dt
    song.wreck = Math.max(song.wreck - dt / RECOVER_SECONDS, 0)
  } else if (song.elapsed >= COUNT_IN_SECONDS) {
    song.wreck = Math.min(song.wreck + dt / WRECK_SECONDS, 1)
    song.wrecked = song.wreck >= 1
  }
  song.elapsed += dt
  return song
}

/** How much of its time a jam that ends in a trainwreck still banks. */
export const WRECK_SHARE = 0.5

/** What a jam banks, in whole jam seconds: all of it landed, part of it wrecked. */
export function bankedSeconds(song: Song): number {
  return Math.floor(song.jamSeconds * (song.wrecked ? WRECK_SHARE : 1))
}

/** Jam seconds as a track time: 1122 is "18:42". */
export function formatJamTime(seconds: number): string {
  const whole = Math.max(Math.floor(seconds), 0)
  const minutes = Math.floor(whole / 60)
  return `${minutes}:${String(whole % 60).padStart(2, "0")}`
}

/** What fans would call a jam of this length. */
export function jamLabel(seconds: number): string {
  if (seconds < 3 * 60) return "Ripcord"
  if (seconds < 10 * 60) return "Type I"
  if (seconds < TYPE_II_JAM_SECONDS) return "Deep"
  return "Type II"
}
