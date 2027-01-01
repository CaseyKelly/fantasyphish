/**
 * Songs that are out of rotation, from how many shows ago they were last played
 * (terms are defined in CONTEXT.md). No server imports: the picker uses it.
 */

export type Rotation = "rare" | "bustOut"

/** The fewest shows ago a rare song can have been played */
export const RARE_MIN_SHOWS_AGO = 26
/** The most shows ago a rare song can have been played; past this, a bust-out */
export const RARE_MAX_SHOWS_AGO = 100

interface RotationSong {
  gap: number | null
  playedThisRun: boolean
}

/** How many shows ago a song was last played (1 is the last show); null when we don't know. */
export function showsAgo(song: { gap: number | null }): number | null {
  return song.gap === null ? null : song.gap + 1
}

/**
 * Whether a song is rare or a bust-out. Null when it's neither, or when we
 * don't know when it was last played.
 */
export function rotationOf(song: RotationSong): Rotation | null {
  // Its gap can be a day behind, so a bust-out played last night isn't one now
  if (song.playedThisRun) return null
  const ago = showsAgo(song)
  if (ago === null || ago < RARE_MIN_SHOWS_AGO) return null
  return ago <= RARE_MAX_SHOWS_AGO ? "rare" : "bustOut"
}

/**
 * The rare songs or the bust-outs, in the order given. Bust-outs go by how recently
 * they were played instead: almost none has been played in recent years, so
 * the picker's usual order would just be alphabetical.
 */
export function songsByRotation<T extends RotationSong>(
  songs: T[],
  rotation: Rotation
): T[] {
  const matching = songs.filter((song) => rotationOf(song) === rotation)
  return rotation === "bustOut"
    ? // Never null: only a known gap makes a song a bust-out
      matching.sort((a, b) => Number(a.gap) - Number(b.gap))
    : matching
}
