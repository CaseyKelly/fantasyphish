import { prisma } from "@/lib/prisma"
import { withRetry } from "@/lib/db-retry"

/**
 * Every song for the song picker, the most played in recent years first
 * (`recentTimesPlayed`), then by name. The home page's guest picker (through
 * /api/songs) and both pick pages load songs here, so the order always agrees.
 */
export async function getPickerSongs() {
  return withRetry(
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
  )
}
