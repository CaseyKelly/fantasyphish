import { getTimezoneForLocation } from "./timezone"

const PHISHNET_API_BASE = "https://api.phish.net/v5"

/** Phish's artist id on phish.net; its shows and setlists endpoints also return other acts. */
export const PHISH_ARTIST_ID = 1

interface PhishNetResponse<T> {
  error: boolean
  error_message: string
  data: T
}

interface PhishNetShow {
  showid: number
  showdate: string
  venue: string
  city: string
  state: string
  country: string
  setlistnotes: string
  tour_name: string
  tourid: number
  // The shows endpoints also return side projects; see PHISH_ARTIST_ID
  artistid: number
  artist_name: string
}

interface PhishNetSetlistSong {
  songid: number
  song: string
  slug: string
  position: number
  set: string
  isjam: number
  isreprise: number
  transition: string
  footnote: string
  // The setlists-by-date endpoint returns every act that played that date
  // (side projects, guest appearances); see PHISH_ARTIST_ID
  artistid: number
  artist_name: string
  // Additional properties from the API response
  showid: number
  showdate: string
  venue: string
  city: string
  state: string
  country: string
  setlistnotes: string
  tourname: string
  tourid: number
}

interface PhishNetSetlist {
  showid: number
  showdate: string
  venue: string
  city: string
  state: string
  country: string
  setlistnotes: string
  tour_name: string
  tourid: number
  songs: PhishNetSetlistSong[]
}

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

async function fetchPhishNet<T>(
  endpoint: string,
  options?: { cache?: RequestCache }
): Promise<T> {
  const apiKey = process.env.PHISHNET_API_KEY
  if (!apiKey) {
    throw new Error("PHISHNET_API_KEY is not configured")
  }

  const url = `${PHISHNET_API_BASE}${endpoint}?apikey=${apiKey}`
  const response = await fetch(url, {
    // Allow cache override for progressive scoring (need fresh data during shows)
    // Default to 5 minute cache for other endpoints
    cache: options?.cache,
    next: options?.cache === undefined ? { revalidate: 300 } : undefined,
  })

  if (!response.ok) {
    throw new Error(
      `phish.net API error: ${response.status} ${response.statusText}`
    )
  }

  const json: PhishNetResponse<T> = await response.json()

  if (json.error) {
    throw new Error(`phish.net API error: ${json.error_message}`)
  }

  return json.data
}

export async function getRecentShows(
  limit: number = 10
): Promise<PhishNetShow[]> {
  try {
    const shows = await fetchPhishNet<PhishNetShow[]>("/shows/recent")
    return (shows || []).slice(0, limit)
  } catch (error) {
    console.error("Error fetching recent shows:", error)
    return []
  }
}

export async function getSetlist(
  showDate: string,
  options?: { noCache?: boolean }
): Promise<PhishNetSetlist | null> {
  try {
    // Format: YYYY-MM-DD
    const allActsRows = await fetchPhishNet<PhishNetSetlistSong[] | null>(
      `/setlists/showdate/${showDate}`,
      // Use no-cache for progressive scoring to get fresh setlist data
      options?.noCache ? { cache: "no-store" } : undefined
    )
    // Keep only Phish's songs: on a date a side project also played, the
    // other act's rows come back too (and can sort ahead of Phish's opener).
    // The API has no artist filter for this endpoint, so filter here.
    const songData = (allActsRows || []).filter(
      (song) => song.artistid === PHISH_ARTIST_ID
    )

    if (songData.length > 0) {
      // The API returns an array of song objects, but we need to transform it
      // into a setlist object with a songs array and show metadata
      const firstSong = songData[0]

      // Log the actual API response date vs requested date to debug timezone issues
      console.log(
        `[getSetlist] Requested date: ${showDate}, API returned date: ${firstSong.showdate}`
      )

      // Create a proper setlist object using metadata from the first song
      const setlist: PhishNetSetlist = {
        showid: firstSong.showid,
        showdate: firstSong.showdate, // Use the API response date (the actual show date)
        venue: firstSong.venue,
        city: firstSong.city,
        state: firstSong.state,
        country: firstSong.country,
        setlistnotes: firstSong.setlistnotes,
        tour_name: firstSong.tourname || "",
        tourid: firstSong.tourid,
        songs: songData, // The full array of songs with their original dates
      }

      return setlist
    }
    return null
  } catch (error) {
    console.error(`Error fetching setlist for ${showDate}:`, error)
    return null
  }
}

export async function getAllSongs(): Promise<PhishNetSong[]> {
  try {
    const songs = await fetchPhishNet<PhishNetSong[]>("/songs")
    return songs || []
  } catch (error) {
    console.error("Error fetching songs:", error)
    return []
  }
}

/**
 * Every show phish.net lists for a year, fresh (no cache), for tour sync.
 * Unlike the other helpers here this throws on failure, so a phish.net
 * outage fails the sync instead of looking like a year with no shows.
 */
export async function getShowsByYear(year: number): Promise<PhishNetShow[]> {
  const shows = await fetchPhishNet<PhishNetShow[] | null>(
    `/shows/showyear/${year}`,
    { cache: "no-store" }
  )
  return shows || []
}

/**
 * Every song Phish played in a year, one row per performance, fresh (no
 * cache). Throws on failure, like `getShowsByYear()`, so an outage can't look
 * like a year with no shows. Side projects' rows are dropped, as in
 * `getSetlist()`.
 */
export async function getSetlistSongsByYear(
  year: number
): Promise<PhishNetSetlistSong[]> {
  const rows = await fetchPhishNet<PhishNetSetlistSong[] | null>(
    `/setlists/showyear/${year}`,
    { cache: "no-store" }
  )
  return (rows || []).filter((song) => song.artistid === PHISH_ARTIST_ID)
}

// Normalize song name for comparison
export function normalizeSongName(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^\w\s]/g, "")
    .replace(/\s+/g, " ")
}

// Helper to extract timezone from show data
export function extractTimezone(show: PhishNetShow): string {
  return getTimezoneForLocation(show.state)
}

// Minimal entity map covers what phish.net setlist notes actually use;
// extend only if real-world data shows gaps.
const HTML_ENTITY_MAP: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&nbsp;": " ",
}

// Converts phish.net's raw HTML setlist/footnote strings into clean,
// readable plain text without a DOM/sanitizer dependency. Used instead of
// dangerouslySetInnerHTML so we never render untrusted HTML directly.
export function stripSetlistHtml(html: string | null | undefined): string {
  if (!html) return ""

  let text = html
    .replace(/<\/p>\s*<p[^>]*>/gi, "\n\n")
    .replace(/<p[^>]*>/gi, "")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    // Footnote reference markers -> "[1]" instead of a bare superscript digit
    .replace(/<sup[^>]*>(.*?)<\/sup>/gi, " [$1]")
    // Drop links, keep their text (avoid rendering unsanitized hrefs)
    .replace(/<a[^>]*>(.*?)<\/a>/gi, "$1")
    // Strip anything else
    .replace(/<[^>]+>/g, "")

  text = text.replace(
    /&amp;|&lt;|&gt;|&quot;|&#39;|&apos;|&nbsp;/g,
    (entity) => HTML_ENTITY_MAP[entity] ?? entity
  )

  return text
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

export type { PhishNetShow, PhishNetSetlist, PhishNetSetlistSong, PhishNetSong }
