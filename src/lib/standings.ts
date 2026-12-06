import { playerStats, type StatsSubmission } from "@/lib/player-stats"

// The Standings rules (terms are defined in CONTEXT.md): how players are
// totalled and ranked. Pure, so the live leaderboard, tour history and
// completing a tour all rank the same way whatever query fed them; the
// queries live in leaderboard.ts.

/** The lowest rank that still stands on a tour's podium. */
export const PODIUM_LAST_RANK = 3

/** A player's totals in Standings, from their counted submissions. */
export interface StandingTotals {
  totalPoints: number
  showsPlayed: number
  avgPoints: number
}

/**
 * Orders entries by total points, highest first, and gives each its rank.
 * Entries with the same total share a rank and the next rank skips past them
 * (1, 1, 3). Tied entries keep their input order.
 */
export function rankStandings<T extends { totalPoints: number }>(
  entries: readonly T[]
): Array<T & { rank: number }> {
  const sorted = [...entries].sort((a, b) => b.totalPoints - a.totalPoints)
  let rank = 1
  return sorted.map((entry, index) => {
    if (index > 0 && entry.totalPoints !== sorted[index - 1].totalPoints) {
      rank = index + 1
    }
    return { ...entry, rank }
  })
}

/** Whether a ranked entry stands on the podium (ranks 1 to 3, ties included). */
export function isOnPodium(entry: { rank: number }): boolean {
  return entry.rank <= PODIUM_LAST_RANK
}

/**
 * Ranked standings from each player's submissions. Totals come from
 * `playerStats()`, which keeps only counted submissions, so a query that let
 * an uncounted one through still can't change anyone's total. Each player
 * comes back with its totals and rank in place of its submissions.
 */
export function standingsFrom<
  P extends { submissions: readonly StatsSubmission[] },
>(
  players: readonly P[],
  now: Date = new Date()
): Array<Omit<P, "submissions"> & StandingTotals & { rank: number }> {
  return rankStandings(
    players.map((player) => {
      const { submissions, ...rest } = player
      const { totalPoints, showsPlayed, avgPoints } = playerStats(
        submissions,
        now
      )
      return { ...rest, totalPoints, showsPlayed, avgPoints }
    })
  )
}
