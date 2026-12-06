import type { Prisma } from "@prisma/client"
import type { PhishNetSetlist, PhishNetSetlistSong } from "@/lib/phishnet"

// When a show becomes Final, worked out from its setlist and when that
// setlist last changed (terms are defined in CONTEXT.md). Nothing here touches
// the database or phish.net, so client components can use it too.

/** A show with an encore becomes final this long after its last song. */
export const ENCORE_FINAL_DELAY_MS = 60 * 60 * 1000

/** A show without an encore becomes final this long after its last song. */
export const NO_ENCORE_FINAL_DELAY_MS = 3 * 60 * 60 * 1000

/** A show with no setlist this long after its lock time stops being checked. */
export const SETLIST_WAIT_MS = 24 * 60 * 60 * 1000

interface FinalTiming {
  /** When the setlist last changed (null until the first song). */
  lastSongAt: Date | null
  hasEncore: boolean
}

/**
 * The songs in a setlist, whether a fresh phish.net response or the saved
 * `Show.setlistJson` (empty for no setlist or anything without a song list).
 */
function songsIn(setlist: unknown): PhishNetSetlistSong[] {
  const songs = (setlist as { songs?: unknown } | null)?.songs
  return Array.isArray(songs) ? songs : []
}

/** Whether any song in the setlist is in the encore. */
export function hasEncore(setlist: unknown): boolean {
  return songsIn(setlist).some((song) => song.set.toLowerCase() === "e")
}

/** How long after its last song a show waits before it becomes final. */
function finalDelayMs(hasEncore: boolean): number {
  return hasEncore ? ENCORE_FINAL_DELAY_MS : NO_ENCORE_FINAL_DELAY_MS
}

/** When a live show becomes final if no more songs are added, or null before its first song. */
export function finalAt(show: FinalTiming): Date | null {
  if (!show.lastSongAt) return null
  return new Date(show.lastSongAt.getTime() + finalDelayMs(show.hasEncore))
}

/** Whether a live show has gone long enough without a new song to become final. */
export function isReadyToFinalize(
  show: FinalTiming,
  now: Date = new Date()
): boolean {
  const at = finalAt(show)
  return at !== null && at.getTime() <= now.getTime()
}

function songsOf(setlist: unknown): string {
  return songsIn(setlist)
    .map((s) => `${s.set}|${s.position}|${s.song}`)
    .join("\n")
}

/**
 * The `lastSongAt` to store after fetching a setlist: now if its songs differ
 * from the saved setlist (or nothing was recorded yet), else unchanged.
 */
export function nextLastSongAt(
  show: { setlistJson: Prisma.JsonValue; lastSongAt: Date | null },
  setlist: PhishNetSetlist,
  now: Date = new Date()
): Date | null {
  const songs = songsOf(setlist)
  if (songs === "") return show.lastSongAt
  if (!show.lastSongAt || songs !== songsOf(show.setlistJson)) return now
  return show.lastSongAt
}

/** Shows that locked before this and still have no setlist are no longer checked. */
export function setlistWaitCutoff(now: Date = new Date()): Date {
  return new Date(now.getTime() - SETLIST_WAIT_MS)
}

/** Whether a show is 24 hours past its lock time with no setlist. */
export function isPastSetlistWait(
  show: { lockTime: Date; hasSetlist: boolean },
  now: Date = new Date()
): boolean {
  return (
    !show.hasSetlist &&
    show.lockTime.getTime() < setlistWaitCutoff(now).getTime()
  )
}

/**
 * Where a show is for players (terms are defined in CONTEXT.md): picks open,
 * locked before the first song, live, or final, in that order. A show moves
 * forward through them, apart from a lock override reopening a locked show
 * before it starts, and an admin reset.
 */
const STATUS_ORDER = ["open", "locked", "live", "final"] as const

export type ShowStatus = (typeof STATUS_ORDER)[number]

/**
 * A show's status from what's saved: final once `isComplete`, live once its
 * saved setlist has a song, else locked or open. `isLocked` is the caller's
 * lock answer: `isShowLocked()` for the picker, or `clockShowStatus()`
 * (`show-lock.ts`) where phish.net mustn't be called.
 */
export function showStatus(show: {
  isComplete: boolean
  isLocked: boolean
  setlistJson: unknown
}): ShowStatus {
  if (show.isComplete) return "final"
  if (songsIn(show.setlistJson).length > 0) return "live"
  return show.isLocked ? "locked" : "open"
}

/**
 * The further along of two answers about the same show, so a page that hears
 * a stale or clock-only answer never moves a show backwards. (An override that
 * reopens a show shows up on the next page load.)
 */
export function laterStatus(a: ShowStatus, b: ShowStatus): ShowStatus {
  return STATUS_ORDER.indexOf(a) >= STATUS_ORDER.indexOf(b) ? a : b
}
