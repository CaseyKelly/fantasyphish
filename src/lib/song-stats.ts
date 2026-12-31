import { prisma } from "@/lib/prisma"
import { isConnectionError, withRetry } from "@/lib/db-retry"
import { getSetlistSongsByYear } from "@/lib/phishnet"
import { songsIn } from "@/lib/show-state"

const PHISHNET_API_BASE = "https://api.phish.net/v5"

/** How many calendar years `recentTimesPlayed` covers, this year included. */
const RECENT_YEARS = 5

/**
 * How long after a show's last song `syncStatsAfterShow()` keeps trying. The
 * daily sync has run by then.
 */
const CATCH_UP_WINDOW_MS = 24 * 60 * 60 * 1000

interface PhishNetSong {
  songid: number
  song: string
  slug: string
  artist: string
  debut: string
  last_played: string
  times_played: number
  gap: number
}

interface PhishNetResponse<T> {
  error: boolean
  error_message: string
  data: T
}

export interface SongStatsSyncSummary {
  updated: number
  errors: number
  total: number
  /** Songs Phish played in the last `RECENT_YEARS` years */
  recentlyPlayed: number
}

async function fetchSongs(): Promise<PhishNetSong[]> {
  const apiKey = process.env.PHISHNET_API_KEY
  if (!apiKey) {
    throw new Error("PHISHNET_API_KEY is not set")
  }

  console.log("[Sync Song Stats] Fetching songs from phish.net API...")
  const response = await fetch(`${PHISHNET_API_BASE}/songs?apikey=${apiKey}`, {
    cache: "no-store",
  })

  if (!response.ok) {
    throw new Error(`API error: ${response.status} ${response.statusText}`)
  }

  const json: PhishNetResponse<PhishNetSong[]> = await response.json()

  if (json.error) {
    throw new Error(`API error: ${json.error_message}`)
  }

  return json.data || []
}

/**
 * How many shows each song was played at in the last `RECENT_YEARS` calendar
 * years, by slug. A song played twice in one show counts once.
 */
async function countRecentPlays(now: Date): Promise<Map<string, number>> {
  const counts = new Map<string, number>()
  const thisYear = now.getUTCFullYear()
  const years = Array.from({ length: RECENT_YEARS }, (_, i) => thisYear - i)
  const songs = (await Promise.all(years.map(getSetlistSongsByYear))).flat()

  const plays = new Set<string>()
  for (const { showid, slug } of songs) {
    const play = `${showid}:${slug}`
    if (plays.has(play)) continue
    plays.add(play)
    counts.set(slug, (counts.get(slug) ?? 0) + 1)
  }

  return counts
}

/**
 * Update every song's `recentTimesPlayed`, which orders the picker's songs
 * (see `getPickerSongs()`), and return how many songs were played. All or
 * nothing: if any year can't be fetched, or phish.net has no setlists at all,
 * it throws and every song keeps the count it had.
 */
async function syncRecentPlays(now: Date): Promise<number> {
  const counts = await countRecentPlays(now)
  if (counts.size === 0) {
    throw new Error(
      `phish.net returned no setlists for the last ${RECENT_YEARS} years`
    )
  }

  // One update per distinct count rather than one per song
  const slugsByCount = new Map<number, string[]>()
  for (const [slug, count] of counts) {
    slugsByCount.set(count, [...(slugsByCount.get(count) ?? []), slug])
  }

  await withRetry(
    () =>
      prisma.$transaction([
        prisma.song.updateMany({
          where: { slug: { notIn: [...counts.keys()] } },
          data: { recentTimesPlayed: 0 },
        }),
        ...[...slugsByCount].map(([count, slugs]) =>
          prisma.song.updateMany({
            where: { slug: { in: slugs } },
            data: { recentTimesPlayed: count },
          })
        ),
      ]),
    { operationName: "update recent song plays" }
  )

  return counts.size
}

/**
 * Clear the `gap` of every song phish.net no longer lists. Songs are matched by
 * slug, so when phish.net changes a slug or drops a song, our row for the old
 * one is never updated again and its gap stays frozen while shows go by. The
 * picker shows no count for a song without a gap. If phish.net lists the slug
 * again, the next sync fills it back in.
 */
async function clearUnlistedGaps(songs: PhishNetSong[]): Promise<void> {
  // No songs at all is a bad answer, not a catalog phish.net emptied
  if (songs.length === 0) return

  const { count } = await withRetry(
    () =>
      prisma.song.updateMany({
        where: {
          slug: { notIn: songs.map((s) => s.slug) },
          gap: { not: null },
        },
        data: { gap: null },
      }),
    { operationName: "clear gaps of unlisted songs" }
  )
  if (count > 0) {
    console.log(
      `[Sync Song Stats] Cleared the gap of ${count} song(s) phish.net no longer lists`
    )
  }
}

/**
 * Update every song's `timesPlayed`, `gap` and `lastPlayed` from phish.net,
 * which power the picker's "played X shows ago", then its `recentTimesPlayed`
 * (see `syncRecentPlays()`). A new song is created; an
 * existing one keeps its name and artist so existing picks don't break. One
 * phish.net no longer lists loses its `gap` (see `clearUnlistedGaps()`). A
 * song that fails to save is counted and skipped. Throws when phish.net fails,
 * the database can't be reached, or not one song could be saved, so the cron
 * checks in as failed.
 */
export async function syncSongStats(): Promise<SongStatsSyncSummary> {
  const songs = await fetchSongs()
  console.log(`[Sync Song Stats] Fetched ${songs.length} songs from phish.net`)
  return saveSongStats(songs)
}

/**
 * Sync song stats soon after a show becomes final, rather than waiting for the
 * daily sync. phish.net can take a while to count a show in its song stats, so
 * the scoring cron calls this on every run:
 *
 * - `up_to_date`: no show became final lately, or every song in its setlist
 *   already has its date (or later) as `lastPlayed`. Never calls phish.net.
 * - `waiting`: phish.net has nothing new for the songs still behind. Saves
 *   nothing; the next run tries again.
 * - `synced`: phish.net has counted the show for at least one of them, so
 *   every song was synced. Any still behind are tried again on the next run.
 *
 * Gives up `CATCH_UP_WINDOW_MS` after the show's last song, so a song
 * phish.net never counts isn't retried forever. Only the latest final show is
 * checked: on back-to-back nights, anything still missing from the earlier one
 * comes in with the later show's sync or the daily one, as both save every song.
 */
export async function syncStatsAfterShow({
  logPrefix,
}: {
  logPrefix: string
}): Promise<"up_to_date" | "waiting" | "synced"> {
  const show = await withRetry(
    () =>
      prisma.show.findFirst({
        where: {
          isComplete: true,
          lastSongAt: { gte: new Date(Date.now() - CATCH_UP_WINDOW_MS) },
        },
        orderBy: { showDate: "desc" },
        select: { showDate: true, lastSongAt: true, setlistJson: true },
      }),
    { operationName: "find latest final show" }
  )
  if (!show) return "up_to_date"

  const slugs = [...new Set(songsIn(show.setlistJson).map((s) => s.slug))]
  const counted = await withRetry(
    () =>
      prisma.song.findMany({
        where: { slug: { in: slugs }, lastPlayed: { gte: show.showDate } },
        select: { slug: true },
      }),
    { operationName: "find songs counted for the show" }
  )
  const countedSlugs = new Set(counted.map((s) => s.slug))
  // A song that debuted at the show isn't in the database yet, so it's behind
  const behind = new Set(slugs.filter((slug) => !countedSlugs.has(slug)))
  if (behind.size === 0) return "up_to_date"

  const showDate = show.showDate.toISOString().split("T")[0]
  const songs = await fetchSongs()
  // Both dates are YYYY-MM-DD, so they compare as text
  const ready = songs.filter(
    (s) => behind.has(s.slug) && s.last_played >= showDate
  ).length
  // Never null: the query above only finds shows with a lastSongAt
  const minutes = Math.round((Date.now() - show.lastSongAt!.getTime()) / 60000)
  console.log(
    `${logPrefix} Song stats for ${showDate}: phish.net has ${ready} of the ${behind.size} song(s) still behind, ${minutes}m after the last song`
  )
  if (ready === 0) return "waiting"

  await saveSongStats(songs)
  return "synced"
}

/** Saves what `fetchSongs()` returned, clears stale gaps, then recounts recent plays. */
async function saveSongStats(
  songs: PhishNetSong[]
): Promise<SongStatsSyncSummary> {
  let updated = 0
  let errors = 0
  const sampleUpdates: string[] = []

  for (const song of songs) {
    try {
      // Parse last_played date if available (expected format: YYYY-MM-DD)
      let lastPlayedDate: Date | null = null
      if (song.last_played) {
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(song.last_played)
        if (match) {
          const [, yearStr, monthStr, dayStr] = match
          const year = Number(yearStr)
          const month = Number(monthStr) - 1 // JS months are 0-based
          const day = Number(dayStr)
          lastPlayedDate = new Date(Date.UTC(year, month, day))
        } else {
          console.warn(
            `[Sync Song Stats] Unexpected last_played format for song "${song.slug}": ${song.last_played}`
          )
        }
      }

      await withRetry(
        async () =>
          prisma.song.upsert({
            where: { slug: song.slug },
            create: {
              name: song.song,
              slug: song.slug,
              artist: song.artist || "Phish",
              timesPlayed: song.times_played || 0,
              gap: song.gap,
              lastPlayed: lastPlayedDate,
            },
            update: {
              // Only update stats, preserve name/artist to avoid breaking existing picks
              timesPlayed: song.times_played || 0,
              gap: song.gap,
              lastPlayed: lastPlayedDate,
            },
          }),
        { operationName: `upsert song ${song.slug}` }
      )
      updated++

      // Log first 3 successful updates as examples
      if (sampleUpdates.length < 3) {
        sampleUpdates.push(
          `${song.song} (gap: ${song.gap}, times: ${song.times_played})`
        )
      }
    } catch (e) {
      // withRetry() always rethrows an Error
      const error = e as Error
      // The database is unreachable, so every song after this would fail too
      if (isConnectionError(error)) throw error

      errors++
      if (errors <= 5) {
        // Only log first 5 errors to avoid spam
        console.error(
          `[Sync Song Stats] Error updating ${song.slug}:`,
          error.message
        )
      }
    }
  }

  // Log sample updates for debugging
  if (sampleUpdates.length > 0) {
    console.log(`[Sync Song Stats] Sample updates: ${sampleUpdates.join(", ")}`)
  }

  console.log(
    `[Sync Song Stats] ✓ Sync complete: ${updated} updated, ${errors} errors`
  )

  if (errors > 0 && updated === 0) {
    throw new Error(`None of the ${songs.length} songs could be saved`)
  }

  await clearUnlistedGaps(songs)

  // After the songs above, so one that just debuted is there to count
  const recentlyPlayed = await syncRecentPlays(new Date())
  console.log(
    `[Sync Song Stats] ✓ Recent plays counted for ${recentlyPlayed} songs`
  )

  return { updated, errors, total: songs.length, recentlyPlayed }
}
