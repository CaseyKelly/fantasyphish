import type { TourStatus } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { withRetry } from "@/lib/db-retry"
import { clockShowStatus } from "@/lib/show-lock"
import type { ShowStatus } from "@/lib/show-state"
import { lastLockedShow, nextOpenShow } from "@/lib/schedule"
import {
  showLeaderboard,
  tourLeaderboard,
  type LeaderboardEntry,
} from "@/lib/leaderboard"
import { isOnPodium } from "@/lib/standings"
import { isNyeRun, newYearDuring } from "@/lib/nye-run"
import { setlistView, type SetlistView } from "@/lib/setlist-matching"

/** A show as the leaderboard names it: where and when. */
export interface LeaderboardShowPlace {
  showDate: Date
  venue: string
  city: string | null
  state: string | null
}

/**
 * The tour card: the tour the leaderboard is about, as it stands now. The
 * same tour gets the same card on both leaderboard pages.
 */
export interface LeaderboardTour {
  name: string
  startDate: Date
  endDate: Date | null
  status: TourStatus
  /** Completed or closed: the card shows final results, not a next show */
  podiumAwarded: boolean
  /** The New Year's run, which gets the 100 shows banner */
  isNyeRun: boolean
  /** Final results ride the hot dog until the tour is closed; the run's always do */
  hotDogPodium: boolean
  /** The tour's next open show, or null when it has none left */
  nextShow: LeaderboardShowPlace | null
}

/** The last locked show as the leaderboard's Show view gets it. */
export interface LeaderboardShow extends LeaderboardShowPlace {
  status: ShowStatus
  /** Midnight at the New Year's Eve show, or null for any other show */
  newYear: Date | null
}

export interface LeaderboardData {
  tour: LeaderboardTour
  tourStandings: LeaderboardEntry[]
  /** The tour's podium: everyone ranked 1 to 3, ties included */
  tourPodium: LeaderboardEntry[]
  /** The tour's last locked show, or null before any show has locked */
  show: LeaderboardShow | null
  showStandings: LeaderboardEntry[]
  /** The last locked show's podium, the same way */
  showPodium: LeaderboardEntry[]
  setlist: SetlistView | null
}

/**
 * Completed or closed: the tour's podium is awarded, and it has a leaderboard
 * page of its own.
 */
export function isPodiumAwarded(status: TourStatus): boolean {
  return status === "COMPLETED" || status === "CLOSED"
}

function place(show: LeaderboardShowPlace): LeaderboardShowPlace {
  return {
    showDate: show.showDate,
    venue: show.venue,
    city: show.city,
    state: show.state,
  }
}

/**
 * Everything both leaderboard pages show about one tour: its card, its
 * standings and podium, and its last locked show with that show's standings,
 * podium and setlist. Null when there is no such tour.
 */
export async function loadLeaderboard(
  tourId: string,
  now: Date = new Date()
): Promise<LeaderboardData | null> {
  const [tour, tourStandings, nextShow, lockedShow] = await Promise.all([
    withRetry(() => prisma.tour.findUnique({ where: { id: tourId } }), {
      operationName: "find tour for leaderboard",
    }),
    tourLeaderboard(tourId),
    nextOpenShow(now, { tourId }),
    lastLockedShow(now, { tourId }),
  ])
  if (!tour) return null

  const showStandings = lockedShow ? await showLeaderboard(lockedShow.id) : []

  return {
    tour: {
      name: tour.name,
      startDate: tour.startDate,
      endDate: tour.endDate,
      status: tour.status,
      podiumAwarded: isPodiumAwarded(tour.status),
      isNyeRun: isNyeRun(tour),
      hotDogPodium: tour.status !== "CLOSED" || isNyeRun(tour),
      nextShow: nextShow ? place(nextShow) : null,
    },
    tourStandings,
    tourPodium: tourStandings.filter(isOnPodium),
    show: lockedShow
      ? {
          ...place(lockedShow),
          status: clockShowStatus(lockedShow, now),
          newYear: newYearDuring(lockedShow),
        }
      : null,
    showStandings,
    showPodium: showStandings.filter(isOnPodium),
    setlist: lockedShow ? setlistView(lockedShow.setlistJson) : null,
  }
}
