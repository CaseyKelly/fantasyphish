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

  const sortedUsers = users
    .map((user) => {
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
        showStreak:
          currentStreak >= STREAK_HIGHLIGHT_MIN ? currentStreak : null,
        avgPoints:
          user.submissions.length > 0
            ? Math.round((totalPoints / user.submissions.length) * 10) / 10
            : 0,
        accuracy:
          totalPicks > 0 ? Math.round((correctPicks / totalPicks) * 100) : 0,
        picksByShow,
      }
    })
    .sort((a, b) => b.totalPoints - a.totalPoints)

  let currentRank = 1
  return sortedUsers.map((user, index) => {
    if (index > 0 && user.totalPoints !== sortedUsers[index - 1].totalPoints) {
      currentRank = index + 1
    }
    return {
      ...user,
      rank: currentRank,
    }
  })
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
