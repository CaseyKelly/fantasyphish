import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { withRetry } from "@/lib/db-retry"
import { countedSubmissionWhere } from "@/lib/player-stats"
import { getStreaksForUsers, STREAK_HIGHLIGHT_MIN } from "@/lib/streaks"
import { standingsFrom, type StandingTotals } from "@/lib/standings"
import { pickView, type PickView, type ViewablePick } from "@/lib/pick-view"

// The Standings queries (terms are defined in CONTEXT.md): which submissions
// count for a tour or a show, loaded and handed to the pure rules in
// standings.ts to total and rank.

export interface LeaderboardShowPicks {
  show: {
    id: string
    showDate: Date
    venue: string
    city: string | null
    state: string | null
  }
  pickView: PickView
}

export interface LeaderboardEntry {
  userId: string
  username: string
  totalPoints: number
  showsPlayed: number
  avgPoints: number
  rank: number
  /** Current show streak, or null when below STREAK_HIGHLIGHT_MIN */
  showStreak: number | null
  picksByShow: LeaderboardShowPicks[]
}

/** What counts toward a tour's Standings: its counted submissions. */
export function tourSubmissionWhere(
  tourId: string
): Prisma.SubmissionWhereInput {
  return { AND: [countedSubmissionWhere(), { show: { tourId } }] }
}

/** What counts toward one show's standings: its counted submissions. */
export function showSubmissionWhere(
  showId: string
): Prisma.SubmissionWhereInput {
  return { AND: [countedSubmissionWhere(), { showId }] }
}

/**
 * What `standingsFrom()` needs from each submission: the counted rule's
 * fields and the points. Every standings query selects at least this, so a
 * field the rule gains can't be missed by one of them.
 */
const standingsSelect = {
  isScored: true,
  totalPoints: true,
  show: { select: { lockTime: true } },
  picks: { select: { wasPlayed: true } },
} satisfies Prisma.SubmissionSelect

/** A tour's leaderboard: its Standings with each player's picks and streak. */
export function tourLeaderboard(tourId: string): Promise<LeaderboardEntry[]> {
  return leaderboard(tourSubmissionWhere(tourId), "find tour leaderboard users")
}

/** One show's leaderboard: the players who picked it, ranked on that show alone. */
export function showLeaderboard(showId: string): Promise<LeaderboardEntry[]> {
  return leaderboard(showSubmissionWhere(showId), "find show leaderboard users")
}

async function leaderboard(
  where: Prisma.SubmissionWhereInput,
  operationName: string
): Promise<LeaderboardEntry[]> {
  const users = await withRetry(
    () =>
      prisma.user.findMany({
        where: { submissions: { some: where } },
        select: {
          id: true,
          username: true,
          submissions: {
            where,
            select: {
              ...standingsSelect,
              show: {
                select: {
                  ...standingsSelect.show.select,
                  id: true,
                  showDate: true,
                  venue: true,
                  city: true,
                  state: true,
                  setCount: true,
                },
              },
              picks: {
                select: {
                  ...standingsSelect.picks.select,
                  id: true,
                  pointsEarned: true,
                  pickType: true,
                  openerSet: true,
                  song: { select: { name: true } },
                },
              },
            },
          },
        },
      }),
    { operationName }
  )

  const streaks = await getStreaksForUsers(users.map((u) => u.id))

  return standingsFrom(
    users.map((user) => {
      const currentStreak = streaks.get(user.id)?.current ?? 0
      return {
        userId: user.id,
        username: user.username,
        showStreak:
          currentStreak >= STREAK_HIGHLIGHT_MIN ? currentStreak : null,
        picksByShow: picksByShow(user.submissions),
        submissions: user.submissions,
      }
    })
  )
}

function picksByShow(
  submissions: ReadonlyArray<{
    totalPoints: number | null
    // setCount labels the opener picks; the page gets the labels, not it
    show: LeaderboardShowPicks["show"] & { setCount: number }
    picks: ViewablePick[]
  }>
): LeaderboardShowPicks[] {
  return submissions
    .map((sub) => ({
      show: {
        id: sub.show.id,
        showDate: sub.show.showDate,
        venue: sub.show.venue,
        city: sub.show.city,
        state: sub.show.state,
      },
      pickView: pickView(sub, sub.show),
    }))
    .sort((a, b) => b.show.showDate.getTime() - a.show.showDate.getTime())
}

export interface TourStanding extends StandingTotals {
  userId: string
  username: string
  rank: number
}

/**
 * A tour's standings without the picks: tour history and the podium's
 * placement achievements. Counted and ranked exactly as `tourLeaderboard()`.
 */
export async function getTourStandings(
  tourId: string
): Promise<TourStanding[]> {
  const where = tourSubmissionWhere(tourId)
  const users = await withRetry(
    () =>
      prisma.user.findMany({
        where: { submissions: { some: where } },
        select: {
          id: true,
          username: true,
          submissions: {
            where,
            select: standingsSelect,
          },
        },
      }),
    { operationName: `find standings for tour ${tourId}` }
  )

  return standingsFrom(
    users.map((user) => ({
      userId: user.id,
      username: user.username,
      submissions: user.submissions,
    }))
  )
}
