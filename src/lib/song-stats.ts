import { prisma } from "@/lib/prisma"
import { isConnectionError, withRetry } from "@/lib/db-retry"
import { getSetlistSongsByYear } from "@/lib/phishnet"

const PHISHNET_API_BASE = "https://api.phish.net/v5"

/** How many calendar years `recentTimesPlayed` covers, this year included. */
const RECENT_YEARS = 5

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
 * Update every song's `timesPlayed`, `gap` and `lastPlayed` from phish.net,
 * which power the picker's "played X shows ago", then its `recentTimesPlayed`
 * (see `syncRecentPlays()`). A new song is created; an
 * existing one keeps its name and artist so existing picks don't break. A
 * song that fails to save is counted and skipped. Throws when phish.net fails,
 * the database can't be reached, or not one song could be saved, so the cron
 * checks in as failed.
 */
export async function syncSongStats(): Promise<SongStatsSyncSummary> {
  const songs = await fetchSongs()
  console.log(`[Sync Song Stats] Fetched ${songs.length} songs from phish.net`)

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

  // After the songs above, so one that just debuted is there to count
  const recentlyPlayed = await syncRecentPlays(new Date())
  console.log(
    `[Sync Song Stats] ✓ Recent plays counted for ${recentlyPlayed} songs`
  )

  return { updated, errors, total: songs.length, recentlyPlayed }
}
