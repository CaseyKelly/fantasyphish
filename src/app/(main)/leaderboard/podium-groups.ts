import type { LeaderboardEntry } from "@/lib/leaderboard"

/** Everyone sharing one podium rank. */
export interface PodiumGroup {
  rank: 1 | 2 | 3
  entries: LeaderboardEntry[]
}

/**
 * A podium (everyone ranked 1 to 3) by competition rank, first place first,
 * so ties land in the same spot. A rank nobody holds is left out.
 */
export function podiumGroups(podium: LeaderboardEntry[]): PodiumGroup[] {
  return ([1, 2, 3] as const)
    .map((rank) => ({
      rank,
      entries: podium.filter((entry) => entry.rank === rank),
    }))
    .filter((group) => group.entries.length > 0)
}
