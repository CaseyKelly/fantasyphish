import { prisma } from "@/lib/prisma"
import { withRetry } from "@/lib/db-retry"
import { loadPlayedThisRun } from "@/lib/played-this-run"

/** A song as the picker gets it. */
export interface PickerSong {
  id: string
  name: string
  slug: string
  artist: string
  timesPlayed: number
  /** Shows since it was last played; null when we don't know */
  gap: number | null
  lastPlayed: Date | null
  playedThisRun: boolean
}

/**
 * Every song for a show's picker, the most played in recent years first
 * (`recentTimesPlayed`), then by name, each with whether it was played this
 * run (`loadPlayedThisRun()`). The home page's guest picker (through /api/songs)
 * and both pick pages load songs here, so they always agree. Without a show,
 * no song counts as played this run.
 */
export async function getPickerSongs(
  showId: string | null
): Promise<PickerSong[]> {
  const [songs, isPlayedThisRun] = await Promise.all([
    withRetry(
      () =>
        prisma.song.findMany({
          orderBy: [{ recentTimesPlayed: "desc" }, { name: "asc" }],
          select: {
            id: true,
            name: true,
            slug: true,
            artist: true,
            timesPlayed: true,
            gap: true,
            lastPlayed: true,
          },
        }),
      { operationName: "find songs for the picker" }
    ),
    loadPlayedThisRun(showId),
  ])
  return songs.map((song) => ({
    ...song,
    playedThisRun: isPlayedThisRun(song.name),
  }))
}
