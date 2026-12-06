import type { TourStatus } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { withRetry } from "@/lib/db-retry"
import {
  getTourStandings,
  isOnPodium,
  tourSubmissionWhere,
  type TourStanding,
} from "@/lib/leaderboard"
import {
  grantAchievement,
  tourPlacementAchievement,
} from "@/lib/achievement-awards"

// A tour's status and the admin steps that move it forward (terms are
// defined in CONTEXT.md): Upcoming → Active → Completed → Closed. Nothing
// moves a tour back. Every status change goes through changeTourStatus().

export type TourAction = "activate" | "complete" | "close"

const STATUS_AFTER: Record<TourAction, TourStatus> = {
  activate: "ACTIVE",
  complete: "COMPLETED",
  close: "CLOSED",
}

/** How long before an upcoming tour's show locks the admin pages warn. */
export const UPCOMING_LOCK_WARNING_MS = 7 * 24 * 60 * 60 * 1000

/**
 * How long after a show's lock time the warning stays up. Scoring stops
 * checking a show this long after its lock time, so past it the warning
 * can't be acted on.
 */
export const UPCOMING_LOCK_WARNING_GRACE_MS = 24 * 60 * 60 * 1000

/** What the status rules need to know about a tour. */
export interface TourProgress {
  status: TourStatus
  showCount: number
  finalShowCount: number
  /** Players with a counted submission in the tour */
  playerCount: number
}

export interface TourSummary extends TourProgress {
  id: string
  name: string
  startDate: Date
  endDate: Date | null
}

/**
 * The one step a tour can take next, or null once it's closed. An active
 * tour is completed, unless it's over and nobody played it: then there's no
 * podium to award, so it's closed straight away.
 */
export function nextTourAction(tour: TourProgress): TourAction | null {
  switch (tour.status) {
    case "FUTURE":
      return "activate"
    case "ACTIVE":
      return tour.finalShowCount === tour.showCount && tour.playerCount === 0
        ? "close"
        : "complete"
    case "COMPLETED":
      return "close"
    case "CLOSED":
      return null
  }
}

const NOT_NEXT: Record<TourStatus, string> = {
  FUTURE: "This tour is upcoming; it can only be activated",
  ACTIVE: "This tour is active; complete it first",
  COMPLETED: "This tour is completed; it can only be closed",
  CLOSED: "This tour is already closed",
}

/**
 * Why `action` can't be taken on this tour right now, or null when it can.
 * `otherActiveTourName` is the active tour other than this one, if any: only
 * one tour is active at a time.
 */
export function tourActionBlocker(
  tour: TourProgress,
  action: TourAction,
  otherActiveTourName: string | null
): string | null {
  if (nextTourAction(tour) !== action) return NOT_NEXT[tour.status]

  if (action === "activate" && otherActiveTourName) {
    return `${otherActiveTourName} is active; complete it first`
  }
  if (action === "complete") {
    const notFinal = tour.showCount - tour.finalShowCount
    if (notFinal > 0) {
      return `${notFinal} show${notFinal === 1 ? "" : "s"} not final yet`
    }
  }
  return null
}

async function countPlayers(tourId: string): Promise<number> {
  const players = await withRetry(
    () =>
      prisma.submission.findMany({
        where: tourSubmissionWhere(tourId),
        distinct: ["userId"],
        select: { userId: true },
      }),
    { operationName: `count players in tour ${tourId}` }
  )
  return players.length
}

/**
 * Every tour with its progress, earliest first. Closed tours report no
 * players, since nothing on them can change.
 */
export async function getTourSummaries(): Promise<TourSummary[]> {
  const [tours, finalCounts] = await Promise.all([
    withRetry(
      () =>
        prisma.tour.findMany({
          orderBy: { startDate: "asc" },
          select: {
            id: true,
            name: true,
            status: true,
            startDate: true,
            endDate: true,
            _count: { select: { shows: true } },
          },
        }),
      { operationName: "find tours for admin" }
    ),
    withRetry(
      () =>
        prisma.show.groupBy({
          by: ["tourId"],
          where: { isComplete: true },
          _count: { _all: true },
        }),
      { operationName: "count final shows per tour" }
    ),
  ])

  const finalByTour = new Map(
    finalCounts.map((row) => [row.tourId, row._count._all])
  )

  return Promise.all(
    tours.map(async (tour) => ({
      id: tour.id,
      name: tour.name,
      status: tour.status,
      startDate: tour.startDate,
      endDate: tour.endDate,
      showCount: tour._count.shows,
      finalShowCount: finalByTour.get(tour.id) ?? 0,
      playerCount: tour.status === "CLOSED" ? 0 : await countPlayers(tour.id),
    }))
  )
}

/** The players a tour's completion would award, ranks 1-3 with ties. */
export async function getPodium(tourId: string): Promise<TourStanding[]> {
  return (await getTourStandings(tourId)).filter(isOnPodium)
}

export interface UpcomingTourWarning {
  id: string
  name: string
  /** The earliest lock time among its shows that aren't final */
  lockTime: Date
}

/**
 * Upcoming tours with a show that locks within a week, or locked in the
 * last day. The tour isn't on the leaderboard, and if no tour is active its
 * shows aren't scored, so it needs activating.
 */
export async function getUpcomingTourWarnings(
  now: Date = new Date()
): Promise<UpcomingTourWarning[]> {
  const lockWindow = {
    isComplete: false,
    lockTime: {
      gte: new Date(now.getTime() - UPCOMING_LOCK_WARNING_GRACE_MS),
      lte: new Date(now.getTime() + UPCOMING_LOCK_WARNING_MS),
    },
  }
  const tours = await withRetry(
    () =>
      prisma.tour.findMany({
        where: { status: "FUTURE", shows: { some: lockWindow } },
        orderBy: { startDate: "asc" },
        select: {
          id: true,
          name: true,
          shows: {
            where: lockWindow,
            orderBy: { lockTime: "asc" },
            take: 1,
            select: { lockTime: true },
          },
        },
      }),
    { operationName: "find upcoming tours locking soon" }
  )

  return tours.map((tour) => ({
    id: tour.id,
    name: tour.name,
    lockTime: tour.shows[0].lockTime,
  }))
}

export type TourStatusChange =
  | { status: "not_found" }
  | { status: "blocked"; reason: string }
  | {
      status: "changed"
      tour: { id: string; name: string; status: TourStatus }
      /** Placement achievements given out (completing only) */
      awarded: number
    }

async function awardPodium(tour: { id: string; name: string }) {
  const podium = await getPodium(tour.id)
  let awarded = 0
  for (const placement of [1, 2, 3] as const) {
    const grants = podium
      .filter((standing) => standing.rank === placement)
      .map((standing) => ({
        userId: standing.userId,
        metadata: {
          totalPoints: standing.totalPoints,
          showsPlayed: standing.showsPlayed,
        },
      }))
    if (grants.length === 0) continue
    const result = await grantAchievement(
      tourPlacementAchievement(tour, placement),
      grants
    )
    awarded += result.awarded
  }
  return awarded
}

/**
 * Moves a tour one step forward, the only way a tour's status changes.
 * Checks the rules against the database first (see tourActionBlocker()).
 * Completing awards the podium its placement achievements before the status
 * changes, so a failure partway leaves the tour active to try again; the
 * grants skip players who already have them.
 */
export async function changeTourStatus(
  tourId: string,
  action: TourAction
): Promise<TourStatusChange> {
  const tour = await withRetry(
    () =>
      prisma.tour.findUnique({
        where: { id: tourId },
        select: {
          id: true,
          name: true,
          status: true,
          _count: { select: { shows: true } },
        },
      }),
    { operationName: `find tour ${tourId}` }
  )
  if (!tour) return { status: "not_found" }

  const [finalShowCount, playerCount, otherActive] = await Promise.all([
    withRetry(
      () => prisma.show.count({ where: { tourId, isComplete: true } }),
      { operationName: `count final shows in tour ${tourId}` }
    ),
    countPlayers(tourId),
    withRetry(
      () =>
        prisma.tour.findFirst({
          where: { status: "ACTIVE", id: { not: tourId } },
          select: { name: true },
        }),
      { operationName: "find other active tour" }
    ),
  ])

  const reason = tourActionBlocker(
    {
      status: tour.status,
      showCount: tour._count.shows,
      finalShowCount,
      playerCount,
    },
    action,
    otherActive?.name ?? null
  )
  if (reason) return { status: "blocked", reason }

  const awarded = action === "complete" ? await awardPodium(tour) : 0

  const nextStatus = STATUS_AFTER[action]
  // Only from the status checked above, so two admins can't both move it
  const { count } = await withRetry(
    () =>
      prisma.tour.updateMany({
        where: { id: tourId, status: tour.status },
        data: { status: nextStatus },
      }),
    { operationName: `${action} tour ${tourId}` }
  )
  if (count === 0) {
    return {
      status: "blocked",
      reason: "This tour changed while you were looking; refresh and retry",
    }
  }

  return {
    status: "changed",
    tour: { id: tour.id, name: tour.name, status: nextStatus },
    awarded,
  }
}
