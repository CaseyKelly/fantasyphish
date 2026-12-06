import { clockShowStatus } from "@/lib/show-lock"
import type { ShowStatus } from "@/lib/show-state"
import { lastLockedShow } from "@/lib/schedule"
import {
  showLeaderboard,
  tourLeaderboard,
  type LeaderboardEntry,
} from "@/lib/leaderboard"
import { setlistView, type SetlistView } from "@/lib/setlist-matching"

/** The last locked show as the leaderboard's Show view gets it. */
export interface LeaderboardShow {
  showDate: Date
  venue: string
  city: string | null
  state: string | null
  status: ShowStatus
}

export interface LeaderboardData {
  tourStandings: LeaderboardEntry[]
  /** The tour's last locked show, or null before any show has locked */
  show: LeaderboardShow | null
  showStandings: LeaderboardEntry[]
  setlist: SetlistView | null
}

const NO_LEADERBOARD: LeaderboardData = {
  tourStandings: [],
  show: null,
  showStandings: [],
  setlist: null,
}

/**
 * Everything both leaderboard pages show about one tour: its standings, its
 * last locked show with that show's standings and setlist. Standings are
 * always one tour's, so with no tour there is nothing to show.
 */
export async function loadLeaderboard(
  tourId: string | undefined,
  now: Date = new Date()
): Promise<LeaderboardData> {
  if (!tourId) return NO_LEADERBOARD

  const [tourStandings, show] = await Promise.all([
    tourLeaderboard(tourId),
    lastLockedShow(now, { tourId }),
  ])
  if (!show) return { ...NO_LEADERBOARD, tourStandings }

  return {
    tourStandings,
    show: {
      showDate: show.showDate,
      venue: show.venue,
      city: show.city,
      state: show.state,
      status: clockShowStatus(show, now),
    },
    showStandings: await showLeaderboard(show.id),
    setlist: setlistView(show.setlistJson),
  }
}
