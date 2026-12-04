import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { withRetry } from "@/lib/db-retry"
import { lockTimePassedWhere } from "@/lib/show-lock"
import { getStreaksForUsers, STREAK_HIGHLIGHT_MIN } from "@/lib/streaks"

export interface LeaderboardPick {
  songName: string
  wasPlayed: boolean | null
  pointsEarned: number
  pickType: string
  openerSet: number | null
}

export interface LeaderboardShowPicks {
  show: {
    id: string
    showDate: Date
    venue: string
    city: string | null
    state: string | null
    setCount: number
  }
  totalPoints: number
  picks: LeaderboardPick[]
}

export interface LeaderboardEntry {
  userId: string
  username: string
  totalPoints: number
  showsPlayed: number
  avgPoints: number
  accuracy: number
  rank: number
  /** Current show streak, or null when below STREAK_HIGHLIGHT_MIN */
  showStreak: number | null
  picksByShow: LeaderboardShowPicks[]
}

const NOT_TEST_VENUE: Prisma.SubmissionWhereInput = {
  NOT: { show: { venue: { contains: "Test Venue" } } },
}

export function tourSubmissionWhere(
  tourId?: string
): Prisma.SubmissionWhereInput {
  const now = new Date()
  return tourId
    ? {
        OR: [
          { isScored: true, show: { tourId } },
          { isScored: false, show: { ...lockTimePassedWhere(now), tourId } },
        ],
        ...NOT_TEST_VENUE,
      }
    : {
        OR: [
          { isScored: true },
          { isScored: false, show: lockTimePassedWhere(now) },
        ],
        ...NOT_TEST_VENUE,
      }
}

export function showSubmissionWhere(
  showId: string
): Prisma.SubmissionWhereInput {
  const now = new Date()
  return {
    showId,
    OR: [
      { isScored: true },
      { isScored: false, show: lockTimePassedWhere(now) },
    ],
    ...NOT_TEST_VENUE,
  }
}

export async function getLeaderboard(
  whereClause: Prisma.SubmissionWhereInput,
  operationName: string
): Promise<LeaderboardEntry[]> {
  const users = await withRetry(
    () =>
      prisma.user.findMany({
        where: {
          submissions: { some: whereClause },
        },
        select: {
          id: true,
          username: true,
          submissions: {
            where: whereClause,
            select: {
              totalPoints: true,
              show: {
                select: {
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
                  wasPlayed: true,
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

  const entries = users.map((user) => {
    const currentStreak = streaks.get(user.id)?.current ?? 0
    const totalPoints = user.submissions.reduce(
      (sum, sub) => sum + (sub.totalPoints || 0),
      0
    )
    const totalPicks = user.submissions.length * 13
    const correctPicks = user.submissions.reduce(
      (sum, sub) => sum + sub.picks.filter((p) => p.wasPlayed).length,
      0
    )

    const picksByShow = user.submissions
      .map((sub) => ({
        show: sub.show,
        totalPoints: sub.totalPoints || 0,
        picks: sub.picks.map((pick) => ({
          songName: pick.song.name,
          wasPlayed: pick.wasPlayed,
          pointsEarned: pick.pointsEarned || 0,
          pickType: pick.pickType,
          openerSet: pick.openerSet,
        })),
      }))
      .sort(
        (a, b) =>
          new Date(b.show.showDate).getTime() -
          new Date(a.show.showDate).getTime()
      )

    return {
      userId: user.id,
      username: user.username,
      totalPoints,
      showsPlayed: user.submissions.length,
      showStreak: currentStreak >= STREAK_HIGHLIGHT_MIN ? currentStreak : null,
      avgPoints:
        user.submissions.length > 0
          ? Math.round((totalPoints / user.submissions.length) * 10) / 10
          : 0,
      accuracy:
        totalPicks > 0 ? Math.round((correctPicks / totalPicks) * 100) : 0,
      picksByShow,
    }
  })

  return rankStandings(entries)
}

/** The lowest rank that still stands on a tour's podium. */
export const PODIUM_LAST_RANK = 3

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

export interface TourStanding {
  userId: string
  username: string
  totalPoints: number
  showsPlayed: number
  rank: number
}

/**
 * A tour's standings, counted by the same rule as the live leaderboard
 * (`tourSubmissionWhere`). Used for tour history and placement achievements.
 */
export async function getTourStandings(
  tourId: string
): Promise<TourStanding[]> {
  const submissions = await withRetry(
    () =>
      prisma.submission.findMany({
        where: tourSubmissionWhere(tourId),
        select: {
          userId: true,
          totalPoints: true,
          user: { select: { username: true } },
        },
      }),
    { operationName: `find standings for tour ${tourId}` }
  )

  const totals = new Map<string, Omit<TourStanding, "rank">>()
  for (const submission of submissions) {
    const points = submission.totalPoints || 0
    const existing = totals.get(submission.userId)
    if (existing) {
      existing.totalPoints += points
      existing.showsPlayed += 1
    } else {
      totals.set(submission.userId, {
        userId: submission.userId,
        username: submission.user.username,
        totalPoints: points,
        showsPlayed: 1,
      })
    }
  }

  return rankStandings([...totals.values()])
}

export interface CurrentShowSummary {
  id: string
  showDate: Date
  venue: string
  city: string | null
  state: string | null
  isComplete: boolean
  setlistJson: Prisma.JsonValue
}

/** Most recent show whose picks have locked, within an optional tour. Used for the "This Show" leaderboard tab. */
export async function getCurrentOrLastShow(
  tourId?: string
): Promise<CurrentShowSummary | null> {
  const now = new Date()
  return withRetry(
    () =>
      prisma.show.findFirst({
        where: {
          ...(tourId ? { tourId } : {}),
          ...lockTimePassedWhere(now),
        },
        orderBy: { showDate: "desc" },
        select: {
          id: true,
          showDate: true,
          venue: true,
          city: true,
          state: true,
          isComplete: true,
          setlistJson: true,
        },
      }),
    { operationName: "find current or last show" }
  )
}
