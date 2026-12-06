import type { PickType, Prisma } from "@prisma/client"
import { isSlotHit } from "@/lib/pick-rules"
import { hasLockTimePassed, lockTimePassedWhere } from "@/lib/show-lock"

// A player's numbers: totals, average, accuracy, best show and the pick
// breakdown (terms are defined in CONTEXT.md). Every function here takes all
// of a player's submissions and keeps only the counted ones itself, so no
// caller decides what counts. Standings counts the same way through
// countedSubmissionWhere().

/** What the counted rule needs to know about a submission. */
export interface CountableSubmission {
  isScored: boolean
  show: { lockTime: Date }
}

/**
 * Counted submissions, as a database filter: scored, or their show's lock
 * time has passed. The same rule as isCounted().
 */
export function countedSubmissionWhere(
  now: Date = new Date()
): Prisma.SubmissionWhereInput {
  return {
    OR: [
      { isScored: true },
      { isScored: false, show: lockTimePassedWhere(now) },
    ],
  }
}

/** Whether a submission is counted: scored, or its show's lock time has passed. */
export function isCounted(
  submission: CountableSubmission,
  now: Date = new Date()
): boolean {
  return submission.isScored || hasLockTimePassed(submission.show, now)
}

export interface StatsSubmission extends CountableSubmission {
  totalPoints: number | null
  picks: { wasPlayed: boolean | null }[]
}

export interface PlayerStats<T> {
  /** Counted submissions */
  showsPlayed: number
  totalPoints: number
  /** Points per counted show, to one decimal place */
  avgPoints: number
  /** Counted picks that were played, anywhere in the show */
  correctPicks: number
  /** Every counted pick */
  totalPicks: number
  /** correctPicks as a whole-number percentage of totalPicks */
  accuracy: number
  /** The counted submission with the most points; the earliest given wins a tie */
  bestShow: T | null
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function percent(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 100) : 0
}

/** A player's totals, average, accuracy and best show, from their counted submissions. */
export function playerStats<T extends StatsSubmission>(
  submissions: readonly T[],
  now: Date = new Date()
): PlayerStats<T> {
  const counted = submissions.filter((s) => isCounted(s, now))
  let totalPoints = 0
  let correctPicks = 0
  let totalPicks = 0
  let bestShow: T | null = null

  for (const submission of counted) {
    const points = submission.totalPoints ?? 0
    totalPoints += points
    totalPicks += submission.picks.length
    correctPicks += submission.picks.filter((p) => p.wasPlayed).length
    if (!bestShow || points > (bestShow.totalPoints ?? 0)) bestShow = submission
  }

  return {
    showsPlayed: counted.length,
    totalPoints,
    avgPoints: counted.length > 0 ? round1(totalPoints / counted.length) : 0,
    correctPicks,
    totalPicks,
    accuracy: percent(correctPicks, totalPicks),
    bestShow,
  }
}

export interface BreakdownPick {
  pickType: PickType
  wasPlayed: boolean | null
  pointsEarned: number | null
  song: { id: string; name: string }
}

export interface BreakdownSubmission extends CountableSubmission {
  picks: BreakdownPick[]
}

export interface PickTypeStat {
  hits: number
  attempts: number
  // Whole-number percentage, 0 when there are no attempts
  rate: number
}

export interface SongCount {
  name: string
  count: number
}

export interface PickBreakdown {
  opener: PickTypeStat
  encore: PickTypeStat
  regular: PickTypeStat
  // Shows where both the opener and at least one encore pick hit
  bookendShows: number
  // Most hits in a single show (all pick types)
  mostHitsInShow: number
  uniqueSongsPicked: number
  // Most-picked song across all shows; ties go to the song with more hits,
  // then alphabetically
  favoriteSong: SongCount | null
  // Song that has hit the most times; ties go alphabetically
  mostReliableSong: SongCount | null
}

function toStat(hits: number, attempts: number): PickTypeStat {
  return { hits, attempts, rate: percent(hits, attempts) }
}

/** Hit rates by pick type and song stats, from a player's counted submissions. */
export function pickBreakdown(
  submissions: readonly BreakdownSubmission[],
  now: Date = new Date()
): PickBreakdown {
  const totals: Record<PickType, { hits: number; attempts: number }> = {
    OPENER: { hits: 0, attempts: 0 },
    ENCORE: { hits: 0, attempts: 0 },
    REGULAR: { hits: 0, attempts: 0 },
  }
  const songs = new Map<string, { name: string; picks: number; hits: number }>()
  let bookendShows = 0
  let mostHitsInShow = 0

  for (const submission of submissions) {
    if (!isCounted(submission, now)) continue
    let openerHit = false
    let encoreHit = false
    let showHits = 0

    for (const pick of submission.picks) {
      const hit = pick.wasPlayed === true
      // Opener/encore rates count slot hits only - a slot pick played
      // elsewhere in the show still counts as a song hit below
      const typeHit = pick.pickType === "REGULAR" ? hit : isSlotHit(pick)
      totals[pick.pickType].attempts++
      if (typeHit) {
        totals[pick.pickType].hits++
        if (pick.pickType === "OPENER") openerHit = true
        if (pick.pickType === "ENCORE") encoreHit = true
      }
      if (hit) showHits++

      const song = songs.get(pick.song.id) ?? {
        name: pick.song.name,
        picks: 0,
        hits: 0,
      }
      song.picks++
      if (hit) song.hits++
      songs.set(pick.song.id, song)
    }

    if (openerHit && encoreHit) bookendShows++
    mostHitsInShow = Math.max(mostHitsInShow, showHits)
  }

  const songList = [...songs.values()]
  const favorite = [...songList].sort(
    (a, b) =>
      b.picks - a.picks || b.hits - a.hits || a.name.localeCompare(b.name)
  )[0]
  const reliable = songList
    .filter((s) => s.hits > 0)
    .sort((a, b) => b.hits - a.hits || a.name.localeCompare(b.name))[0]

  return {
    opener: toStat(totals.OPENER.hits, totals.OPENER.attempts),
    encore: toStat(totals.ENCORE.hits, totals.ENCORE.attempts),
    regular: toStat(totals.REGULAR.hits, totals.REGULAR.attempts),
    bookendShows,
    mostHitsInShow,
    uniqueSongsPicked: songs.size,
    favoriteSong: favorite
      ? { name: favorite.name, count: favorite.picks }
      : null,
    mostReliableSong: reliable
      ? { name: reliable.name, count: reliable.hits }
      : null,
  }
}
