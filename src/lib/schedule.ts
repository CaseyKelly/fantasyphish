import { Prisma, type Show, type Tour } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { withRetry } from "@/lib/db-retry"
import { lockTimeAheadWhere, lockTimePassedWhere } from "@/lib/show-lock"
import { setlistWaitCutoff } from "@/lib/show-state"
import { countedSubmissionWhere } from "@/lib/player-stats"

/**
 * Which show and which tour the app is about right now (terms are defined in
 * `CONTEXT.md`). Every page that needs the current show, the next open show,
 * the current tour, the last locked show or the past tours asks here instead
 * of writing its own query.
 */

export type ShowWithTour = Show & { tour: Tour | null }

/** Earliest show first; a lock override breaks a same-day tie. */
const scheduleOrder = [
  { showDate: "asc" },
  { lockTime: "asc" },
] satisfies Prisma.ShowOrderByWithRelationInput[]

/**
 * Stalled: still no setlist 24 hours after its lock time (cancelled or
 * postponed). Such a show never becomes final, so it's skipped rather than
 * holding up the schedule; admins see it on the in-progress shows page.
 */
function notStalledWhere(now: Date): Prisma.ShowWhereInput {
  return {
    NOT: {
      setlistJson: { equals: Prisma.AnyNull },
      lockTime: { lt: setlistWaitCutoff(now) },
    },
  }
}

/** Shows that could be the current show: not final and not stalled. */
export function currentShowWhere(
  now: Date = new Date()
): Prisma.ShowWhereInput {
  return { isComplete: false, ...notStalledWhere(now) }
}

/**
 * Shows still ahead of their lock time and not final. By the clock only, like
 * `hasLockTimePassed()`: a show that starts early still counts until its lock
 * time.
 */
export function openShowWhere(now: Date = new Date()): Prisma.ShowWhereInput {
  return { isComplete: false, ...lockTimeAheadWhere(now) }
}

/**
 * The current show: the earliest show that isn't final (and isn't stalled),
 * whether it has started or not. What /picks, the home page and /submissions
 * are about. `tourId` limits it to one tour.
 */
export async function currentShow(
  now: Date = new Date(),
  options: { tourId?: string } = {}
): Promise<ShowWithTour | null> {
  return withRetry(
    () =>
      prisma.show.findFirst({
        where: {
          ...currentShowWhere(now),
          ...(options.tourId ? { tourId: options.tourId } : {}),
        },
        orderBy: scheduleOrder,
        include: { tour: true },
      }),
    { operationName: "find current show" }
  )
}

/**
 * The next open show: the earliest show whose lock time is still ahead (see
 * `openShowWhere()`).
 * `lockWithinMs` keeps only one locking that soon (the profile's streak
 * prompt). `tourId` limits it to one tour (the leaderboard's tour card).
 */
export async function nextOpenShow(
  now: Date = new Date(),
  options: { lockWithinMs?: number; tourId?: string } = {}
): Promise<ShowWithTour | null> {
  const lockWithin =
    options.lockWithinMs === undefined
      ? {}
      : lockTimePassedWhere(new Date(now.getTime() + options.lockWithinMs))
  return withRetry(
    () =>
      prisma.show.findFirst({
        where: {
          AND: [openShowWhere(now), lockWithin],
          ...(options.tourId ? { tourId: options.tourId } : {}),
        },
        orderBy: scheduleOrder,
        include: { tour: true },
      }),
    { operationName: "find next open show" }
  )
}

/**
 * The last locked show: a tour's latest show whose lock time has passed, final
 * or not. By the clock only, like `hasLockTimePassed()`. The show the
 * leaderboard's Show view is about.
 */
export async function lastLockedShow(
  now: Date,
  { tourId }: { tourId: string }
): Promise<LastLockedShow | null> {
  return withRetry(
    () =>
      prisma.show.findFirst({
        where: { tourId, ...lockTimePassedWhere(now) },
        orderBy: [{ showDate: "desc" }, { lockTime: "desc" }],
        select: {
          id: true,
          showDate: true,
          venue: true,
          city: true,
          state: true,
          isComplete: true,
          lockTime: true,
          setlistJson: true,
        },
      }),
    { operationName: "find last locked show" }
  )
}

export type LastLockedShow = Pick<
  Show,
  | "id"
  | "showDate"
  | "venue"
  | "city"
  | "state"
  | "isComplete"
  | "lockTime"
  | "setlistJson"
>

/**
 * The tour the main leaderboard is about. Tour status is set by hand on
 * /admin/tours (see tour-status.ts), so this goes down a list and takes the first match:
 *
 * 1. The most recently started ACTIVE tour that's under way: any of its
 *    shows' lock times has passed, final or not, so it stays current on the
 *    days between show nights and after its last show
 * 2. The most recent COMPLETED tour (its podium stays up until it's closed,
 *    and until the next tour is under way)
 * 3. The earliest ACTIVE tour with a show still to come (not under way yet)
 *
 * FUTURE and CLOSED tours are never current.
 */
export async function currentTour(
  now: Date = new Date()
): Promise<Tour | null> {
  const candidates: Array<[string, () => Promise<Tour | null>]> = [
    [
      "find active tour under way",
      () =>
        prisma.tour.findFirst({
          where: {
            status: "ACTIVE",
            shows: { some: lockTimePassedWhere(now) },
          },
          orderBy: { startDate: "desc" },
        }),
    ],
    [
      "find completed tour",
      () =>
        prisma.tour.findFirst({
          where: { status: "COMPLETED", shows: { some: {} } },
          orderBy: { endDate: "desc" },
        }),
    ],
    [
      "find upcoming active tour",
      () =>
        prisma.tour.findFirst({
          where: { status: "ACTIVE", shows: { some: { isComplete: false } } },
          orderBy: { startDate: "asc" },
        }),
    ],
  ]

  for (const [operationName, find] of candidates) {
    const tour = await withRetry(find, { operationName })
    if (tour) return tour
  }
  return null
}

/** Past tours: CLOSED, and at least one counted submission was made in them. */
export function pastTourWhere(now: Date = new Date()): Prisma.TourWhereInput {
  return {
    status: "CLOSED",
    shows: { some: { submissions: { some: countedSubmissionWhere(now) } } },
  }
}

/** The past tours, most recent first (the history page). */
export async function pastTours(
  now: Date = new Date()
): Promise<Array<Tour & { _count: { shows: number } }>> {
  return withRetry(
    () =>
      prisma.tour.findMany({
        where: pastTourWhere(now),
        orderBy: { endDate: "desc" },
        include: { _count: { select: { shows: true } } },
      }),
    { operationName: "find past tours" }
  )
}

/** Whether there are any past tours (the leaderboard's History link). */
export async function hasPastTours(now: Date = new Date()): Promise<boolean> {
  const count = await withRetry(
    () => prisma.tour.count({ where: pastTourWhere(now) }),
    { operationName: "count past tours" }
  )
  return count > 0
}
