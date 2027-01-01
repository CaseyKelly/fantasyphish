/**
 * How often a song comes around, from how many shows ago it was last played
 * (terms are defined in CONTEXT.md). No server imports: the picker uses it.
 */

export type Rotation = "inRotation" | "rare" | "bustOut"

/** The most shows ago a song can have been played and still be in rotation */
export const IN_ROTATION_MAX_SHOWS_AGO = 25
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

/** A song's rotation, or null when we don't know when it was last played. */
export function rotationOf(song: RotationSong): Rotation | null {
  // Its gap can be a day behind, so a bust-out played last night isn't one now
  if (song.playedThisRun) return "inRotation"
  const ago = showsAgo(song)
  if (ago === null) return null
  if (ago <= IN_ROTATION_MAX_SHOWS_AGO) return "inRotation"
  return ago <= RARE_MAX_SHOWS_AGO ? "rare" : "bustOut"
}

/**
 * The songs in one rotation, in the order given. Bust-outs go by how recently
 * they were played instead: almost none has been played in recent years, so
 * the picker's usual order would just be alphabetical.
 */
export function songsInRotation<T extends RotationSong>(
  songs: T[],
  rotation: Rotation
): T[] {
  const matching = songs.filter((song) => rotationOf(song) === rotation)
  return rotation === "bustOut"
    ? // Never null: only a known gap makes a song a bust-out
      matching.sort((a, b) => Number(a.gap) - Number(b.gap))
    : matching
}
