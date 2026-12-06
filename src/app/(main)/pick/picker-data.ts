import type { Tour } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { withRetry } from "@/lib/db-retry"
import { isShowLocked } from "@/lib/show-lock"

/**
 * Everything the song picker needs for one show and one player. Both pick
 * pages load through here: /pick/[showId] for a given show, and /picks for
 * the current show.
 */
export interface PickerData {
  show: {
    id: string
    venue: string
    city: string
    state: string
    showDate: string
    isComplete: boolean
    setCount: number
  }
  tour: Tour | null
  timezone: string | null
  lockTime: string
  isLocked: boolean
  existingPicks?: Array<{
    songId: string
    songName: string
    pickType: "OPENER" | "ENCORE" | "REGULAR"
    openerSet: number | null
    wasPlayed: boolean | null
    pointsEarned: number | null
  }>
  totalPoints?: number | null
  songs: Awaited<ReturnType<typeof getAllSongs>>
  notificationsEnabled: boolean
}

async function getShow(showId: string, userId: string) {
  return withRetry(
    () =>
      prisma.show.findUnique({
        where: { id: showId },
        include: {
          tour: true,
          submissions: {
            where: { userId },
            include: {
              picks: {
                include: { song: true },
              },
            },
          },
        },
      }),
    { operationName: "find show for picks" }
  )
}

async function hasNotificationsEnabled(userId: string): Promise<boolean> {
  const user = await withRetry(
    () =>
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          emailPickReminders: true,
          _count: { select: { pushSubscriptions: true } },
        },
      }),
    { operationName: "check notification preferences for pick page" }
  )

  return !!user?.emailPickReminders || (user?._count.pushSubscriptions ?? 0) > 0
}

async function getAllSongs() {
  return withRetry(
    () =>
      prisma.song.findMany({
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          slug: true,
          artist: true,
          timesPlayed: true,
          gap: true,
          lastPlayed: true,
        },
      }),
    { operationName: "find all songs for picks" }
  )
}

/** The picker's data for a show, or null when there's no such show. */
export async function loadPicker(
  showId: string,
  userId: string
): Promise<PickerData | null> {
  const [show, songs, notificationsEnabled] = await Promise.all([
    getShow(showId, userId),
    getAllSongs(),
    hasNotificationsEnabled(userId),
  ])
  if (!show) return null

  const existingSubmission = show.submissions[0]

  return {
    show: {
      id: show.id,
      venue: show.venue,
      city: show.city || "",
      state: show.state || "",
      showDate: show.showDate.toISOString(),
      isComplete: show.isComplete,
      setCount: show.setCount,
    },
    tour: show.tour ?? null,
    timezone: show.timezone,
    lockTime: show.lockTime.toISOString(),
    isLocked: await isShowLocked(show),
    existingPicks: existingSubmission?.picks.map((pick) => ({
      songId: pick.songId,
      songName: pick.song.name,
      pickType: pick.pickType,
      openerSet: pick.openerSet,
      wasPlayed: pick.wasPlayed,
      pointsEarned: pick.pointsEarned,
    })),
    totalPoints: existingSubmission?.totalPoints,
    songs,
    notificationsEnabled,
  }
}
