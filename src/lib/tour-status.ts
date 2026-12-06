import type { Prisma, TourStatus } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { withRetry } from "@/lib/db-retry"
import {
  getTourStandings,
  tourSubmissionWhere,
  type TourStanding,
} from "@/lib/leaderboard"
import { isOnPodium } from "@/lib/standings"
import {
  grantAchievement,
  tourPlacementAchievement,
} from "@/lib/achievement-awards"

// A tour's status and the admin steps that move it forward (terms are
// defined in CONTEXT.md): Upcoming → Active → Completed → Closed. Nothing
// moves a tour back. Every status change goes through changeTourStatus().

export type TourAction = "activate" | "complete" | "close"

/**
 * The statuses in order, each with the step that moves a tour on to the
 * next one, and what to say when a different step is asked for. A step
 * always lands on the status after the one it's taken from in this list
 * (see statusAfter()), so closing an active tour nobody played lands on
 * CLOSED too.
 */
const LIFECYCLE: readonly {
  status: TourStatus
  next: TourAction | null
  refusal: string
}[] = [
  {
    status: "FUTURE",
    next: "activate",
    refusal: "This tour is upcoming; it can only be activated",
  },
  {
    status: "ACTIVE",
    next: "complete",
    refusal: "This tour is active; complete it first",
  },
  {
    status: "COMPLETED",
    next: "close",
    refusal: "This tour is completed; it can only be closed",
  },
  { status: "CLOSED", next: null, refusal: "This tour is already closed" },
]

function stage(status: TourStatus) {
  return LIFECYCLE.find((entry) => entry.status === status)!
}

/** The status a step moves a tour to. */
export function statusAfter(action: TourAction): TourStatus {
  const index = LIFECYCLE.findIndex((entry) => entry.next === action)
  return LIFECYCLE[index + 1].status
}

/** How long before an upcoming tour's show locks the admin pages warn. */
export const UPCOMING_LOCK_WARNING_MS = 7 * 24 * 60 * 60 * 1000

/**
 * How long after a show's lock time the warning stays up. Scoring stops
 * checking a show this long after its lock time, so past it the warning
 * can't be acted on.
 */
export const UPCOMING_LOCK_WARNING_GRACE_MS = 24 * 60 * 60 * 1000

const CHANGED_MEANWHILE =
  "This tour changed while you were looking; refresh and retry"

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

/** A tour with the step it can take next and why it can't yet, if so. */
export interface TourOverview extends TourSummary {
  action: TourAction | null
  blocker: string | null
}

/**
 * The one step a tour can take next, or null once it's closed. An active
 * tour is completed, unless it's over (it has shows and they're all final)
 * and nobody played it: then there's no podium to award, so it's closed
 * straight away.
 */
export function nextTourAction(tour: TourProgress): TourAction | null {
  const isOverUnplayed =
    tour.showCount > 0 &&
    tour.finalShowCount === tour.showCount &&
    tour.playerCount === 0
  return tour.status === "ACTIVE" && isOverUnplayed
    ? "close"
    : stage(tour.status).next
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
  if (nextTourAction(tour) !== action) return stage(tour.status).refusal

  if (action === "activate" && otherActiveTourName) {
    return `${otherActiveTourName} is active; complete it first`
  }
  if (action === "complete") {
    if (tour.showCount === 0) return "No shows synced for this tour yet"
    const notFinal = tour.showCount - tour.finalShowCount
    if (notFinal > 0) {
      return `${notFinal} show${notFinal === 1 ? "" : "s"} not final yet`
    }
  }
  return null
}

function otherActiveTourName(
  tour: { id: string },
  tours: TourSummary[]
): string | null {
  return (
    tours.find((other) => other.status === "ACTIVE" && other.id !== tour.id)
      ?.name ?? null
  )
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
 * The tours matching `where` with their progress, earliest first: the one
 * place both the admin page and changeTourStatus() read it from. Closed
 * tours report no players, since nothing on them can change.
 */
async function loadTourSummaries(
  where: Prisma.TourWhereInput
): Promise<TourSummary[]> {
  const tours = await withRetry(
    () =>
      prisma.tour.findMany({
        where,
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
    { operationName: "find tours with progress" }
  )
  const finalCounts = await withRetry(
    () =>
      prisma.show.groupBy({
        by: ["tourId"],
        where: { isComplete: true, tourId: { in: tours.map((t) => t.id) } },
        _count: { _all: true },
      }),
    { operationName: "count final shows per tour" }
  )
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

/** Every tour, earliest first, with its next step and what blocks it. */
export async function getTourOverviews(): Promise<TourOverview[]> {
  const tours = await loadTourSummaries({})
  return tours.map((tour) => {
    const action = nextTourAction(tour)
    return {
      ...tour,
      action,
      blocker: action
        ? tourActionBlocker(tour, action, otherActiveTourName(tour, tours))
        : null,
    }
  })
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
  | { outcome: "not_found" }
  | { outcome: "blocked"; reason: string }
  | {
      outcome: "changed"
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
 * Postgres refused a serializable transaction that raced another one
 * (SQLSTATE 40001). Depending on whether it fails on a statement or on
 * commit, Prisma reports it as P2034 or the pg adapter's own
 * TransactionWriteConflict, so both are matched, by their fields rather
 * than `instanceof` (when @prisma/client loads as both ESM and CommonJS,
 * as under tsx, the error comes from a different copy of the class).
 */
function isWriteConflict(error: unknown): boolean {
  const fields = (value: unknown) =>
    typeof value === "object" && value !== null
      ? (value as { code?: unknown; kind?: unknown; originalCode?: unknown })
      : {}
  const top = fields(error)
  const cause = fields((error as { cause?: unknown } | null)?.cause)
  return (
    top.code === "P2034" ||
    cause.kind === "TransactionWriteConflict" ||
    cause.originalCode === "40001"
  )
}

/**
 * Writes the step, or says why it can't be written. Activating re-checks
 * for another active tour in the same serializable transaction as the
 * write, so two admins activating two tours at once can't both succeed:
 * Postgres aborts one of them. The write only moves the tour from the
 * status that was checked, so two admins can't both move the same tour.
 */
async function writeStep(
  tour: TourSummary,
  action: TourAction
): Promise<string | null> {
  try {
    return await withRetry(
      () =>
        prisma.$transaction(
          async (tx) => {
            if (action === "activate") {
              const other = await tx.tour.findFirst({
                where: { status: "ACTIVE", id: { not: tour.id } },
                select: { name: true },
              })
              if (other) return tourActionBlocker(tour, action, other.name)
            }
            const { count } = await tx.tour.updateMany({
              where: { id: tour.id, status: tour.status },
              data: { status: statusAfter(action) },
            })
            return count === 0 ? CHANGED_MEANWHILE : null
          },
          { isolationLevel: "Serializable" }
        ),
      { operationName: `${action} tour ${tour.id}` }
    )
  } catch (error) {
    if (isWriteConflict(error)) return CHANGED_MEANWHILE
    throw error
  }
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
  // This tour, and the active one if it's another, read the same way the
  // admin page reads them
  const tours = await loadTourSummaries({
    OR: [{ id: tourId }, { status: "ACTIVE" }],
  })
  const tour = tours.find((t) => t.id === tourId)
  if (!tour) return { outcome: "not_found" }

  const reason = tourActionBlocker(
    tour,
    action,
    otherActiveTourName(tour, tours)
  )
  if (reason) return { outcome: "blocked", reason }

  const awarded = action === "complete" ? await awardPodium(tour) : 0

  const refused = await writeStep(tour, action)
  if (refused) return { outcome: "blocked", reason: refused }

  return {
    outcome: "changed",
    tour: { id: tour.id, name: tour.name, status: statusAfter(action) },
    awarded,
  }
}
