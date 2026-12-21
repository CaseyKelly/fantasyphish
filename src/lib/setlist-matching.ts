import type { PickType, Prisma } from "@prisma/client"
import {
  normalizeSongName,
  stripSetlistHtml,
  type PhishNetSetlist,
} from "@/lib/phishnet"
import { getOpenerSet } from "@/lib/pick-rules"

// Which setlist song each pick matches (terms are defined in CONTEXT.md).
// Scoring and the results page both go through here, so the points a pick
// earns and where the page shows it always agree.

/** The fields of a setlist song that matching looks at. */
export interface SetlistSongRef {
  song: string
  set: string
  position: number
}

/** The fields of a pick that matching looks at. */
export interface MatchablePick {
  pickType: PickType
  openerSet?: number | null
  song: { name: string }
}

/** Where a pick's song was played. */
export interface PickMatch {
  /** Index into the songs in play order (see `songsInPlayOrder()`). */
  index: number
  /** Whether that song is in the pick's slot (see `isInSlot()`). */
  inSlot: boolean
}

const SET_ORDER: Record<string, number> = { "1": 1, "2": 2, "3": 3, e: 4 }

/** Whether two song names are the same song: case, punctuation and spacing don't count. */
export function isSameSong(a: string, b: string): boolean {
  return normalizeSongName(a) === normalizeSongName(b)
}

/** A setlist's songs in the order they were played: by set, encore last, then position. */
export function songsInPlayOrder<T extends SetlistSongRef>(songs: T[]): T[] {
  return [...songs].sort((a, b) => {
    const aSet = SET_ORDER[a.set.toLowerCase()] || 5
    const bSet = SET_ORDER[b.set.toLowerCase()] || 5
    if (aSet !== bSet) return aSet - bSet
    return a.position - b.position
  })
}

/** What scoring needs from a setlist, in play order. */
export interface ParsedSetlist {
  /** First song of each numbered set, keyed by set number (1, 2, 3...) */
  setOpeners: Record<number, string>
  encoreSongs: string[]
  allSongs: string[]
  /** Every song in play order, for `matchPick()` */
  songs: SetlistSongRef[]
}

export function parseSetlist(setlist: PhishNetSetlist | null): ParsedSetlist {
  return parseSongsInPlayOrder(songsInPlayOrder(setlist?.songs ?? []))
}

/** `parseSetlist()` for songs already in play order (see `songsInPlayOrder()`). */
export function parseSongsInPlayOrder(songs: SetlistSongRef[]): ParsedSetlist {
  const setOpeners: Record<number, string> = {}
  for (const s of songs) {
    const setNumber = Number(s.set)
    if (Number.isInteger(setNumber) && !(setNumber in setOpeners)) {
      setOpeners[setNumber] = s.song
    }
  }

  return {
    setOpeners,
    encoreSongs: songs
      .filter((s) => s.set.toLowerCase() === "e")
      .map((s) => s.song),
    allSongs: songs.map((s) => s.song),
    songs,
  }
}

/** Each set's opener for a log line, e.g. "Set 1: Tweezer, Set 2: Ghost". */
export function formatSetOpeners(parsed: ParsedSetlist): string {
  const openers = Object.entries(parsed.setOpeners).map(
    ([set, song]) => `Set ${set}: ${song}`
  )
  return openers.length > 0 ? openers.join(", ") : "N/A"
}

/**
 * Whether the song at `index` (in play order) is in this pick's slot: the
 * first song of the picked set for an opener pick, any encore song for an
 * encore pick. A regular pick has no slot.
 */
function isInSlot(
  pick: MatchablePick,
  songs: SetlistSongRef[],
  index: number
): boolean {
  const set = songs[index].set
  if (pick.pickType === "ENCORE") return set.toLowerCase() === "e"
  if (pick.pickType !== "OPENER") return false
  // Set numbers are read the same way parseSetlist() reads them
  return (
    Number(set) === getOpenerSet(pick) &&
    songs.findIndex((song) => song.set === set) === index
  )
}

/**
 * Where a pick's song was played, given the setlist's songs in play order:
 * the occurrence in its slot when there is one, else the first time it was
 * played. Null if it wasn't played.
 */
export function matchPick(
  pick: MatchablePick,
  songs: SetlistSongRef[]
): PickMatch | null {
  let first: number | null = null
  for (let index = 0; index < songs.length; index++) {
    if (!isSameSong(songs[index].song, pick.song.name)) continue
    if (isInSlot(pick, songs, index)) return { index, inSlot: true }
    first ??= index
  }
  return first === null ? null : { index: first, inSlot: false }
}

/** A setlist song as the results and leaderboard pages show it. */
export interface SetlistViewSong {
  song: string
  position: number
  footnote: string
  /**
   * The id of the pick that matched this song, if any (see `matchPick()`).
   * How that pick did is its row in the pick view (`pickView()`).
   */
  pickId: string | null
}

/** One set's songs under its heading. */
export interface SetlistSet {
  /** "Set 1", "Encore", or "Encore 2" for a second encore */
  name: string
  songs: SetlistViewSong[]
}

export interface SetlistView {
  setlistNotes: string
  /** In play order, encore last */
  sets: SetlistSet[]
}

/** A set's heading: "Set 1", "Encore", "Encore 2". */
function setName(set: string): string {
  const lower = set.toLowerCase()
  if (lower === "e") return "Encore"
  const encore = lower.match(/^e(\d+)$/)
  return encore ? `Encore ${encore[1]}` : `Set ${set}`
}

/**
 * A saved setlist ready to show: grouped by set in play order, HTML
 * stripped, marking where each of these picks was played. Null when there is
 * no setlist.
 */
export function setlistView(
  setlistJson: Prisma.JsonValue,
  picks: (MatchablePick & { id: string })[] = []
): SetlistView | null {
  if (!setlistJson) return null
  const setlist = setlistJson as unknown as PhishNetSetlist
  const songs = songsInPlayOrder(setlist.songs ?? [])

  const pickAt = new Map<number, string>()
  for (const pick of picks) {
    const match = matchPick(pick, songs)
    if (match && !pickAt.has(match.index)) {
      pickAt.set(match.index, pick.id)
    }
  }

  // Keyed by name, so each set appears once, where its first song was played
  const songsBySet = new Map<string, SetlistViewSong[]>()
  songs.forEach((song, index) => {
    const name = setName(song.set)
    const inSet = songsBySet.get(name) ?? []
    songsBySet.set(name, inSet)
    inSet.push({
      song: song.song,
      position: song.position,
      footnote: stripSetlistHtml(song.footnote),
      pickId: pickAt.get(index) ?? null,
    })
  })

  return {
    setlistNotes: stripSetlistHtml(setlist.setlistnotes),
    sets: Array.from(songsBySet, ([name, songs]) => ({ name, songs })),
  }
}
