import { prisma } from "@/lib/prisma"
import { withRetry } from "@/lib/db-retry"
import { normalizeSongName } from "@/lib/phishnet"
import { songsIn } from "@/lib/show-state"

// Which songs were played earlier in a show's run (terms are defined in
// CONTEXT.md). A hint for players: it never decides whether a song can be picked.

interface RunShow {
  id: string
  venue: string
  tourId: string | null
  showDate: Date
}

/**
 * The shows before this one in its run, latest first: same tour, same venue,
 * with no show at another venue in between. Days off don't end a run. Pass
 * every show, not just the tour's: phish.net files one-off shows from
 * different years under one tour, and only the shows between them set those
 * runs apart.
 */
export function earlierInRun(showId: string, shows: RunShow[]): RunShow[] {
  const show = shows.find((s) => s.id === showId)
  if (!show?.tourId) return []

  const earlier = shows
    .filter((s) => s.showDate < show.showDate)
    .sort((a, b) => b.showDate.getTime() - a.showDate.getTime())
  const elsewhere = earlier.findIndex((s) => s.venue !== show.venue)
  const sameVenue = elsewhere === -1 ? earlier : earlier.slice(0, elsewhere)
  return sameVenue.filter((s) => s.tourId === show.tourId)
}

/** The names in the saved setlists of the shows before this one in its run. */
async function namesPlayedThisRun(showId: string): Promise<Set<string>> {
  const shows = await withRetry(
    () =>
      prisma.show.findMany({
        select: { id: true, venue: true, tourId: true, showDate: true },
      }),
    { operationName: "find shows for the run" }
  )
  const earlier = earlierInRun(showId, shows)
  if (earlier.length === 0) return new Set()

  const played = await withRetry(
    () =>
      prisma.show.findMany({
        where: { id: { in: earlier.map((s) => s.id) } },
        select: { setlistJson: true },
      }),
    { operationName: "find setlists for the run" }
  )
  return new Set(
    played
      .flatMap((s) => songsIn(s.setlistJson))
      .map((s) => normalizeSongName(s.song))
  )
}

/**
 * Loads a show's run and returns whether a song was played this run, by name.
 * Always false on a run's first night, or without a show. Never throws: if the
 * run can't be read, no song is marked, so a hint can't stop anyone picking.
 */
export async function loadPlayedThisRun(
  showId: string | null
): Promise<(songName: string) => boolean> {
  if (!showId) return () => false

  try {
    const names = await namesPlayedThisRun(showId)
    return (songName) => names.has(normalizeSongName(songName))
  } catch (error) {
    console.error("Error finding songs played this run:", error)
    return () => false
  }
}
