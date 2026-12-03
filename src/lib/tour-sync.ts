import type { PrismaClient, Show } from "@prisma/client"
import { withRetry } from "@/lib/db-retry"
import { computeLockTime } from "@/lib/show-lock"
import { getTimezoneForLocation } from "@/lib/timezone"

/** The phish.net fields tour sync reads for one show. */
export interface SyncShowData {
  showdate: string
  venue: string
  city: string
  state: string
  country: string
}

/** The stored fields tour sync compares against. */
export type ExistingSyncShow = Pick<
  Show,
  | "venue"
  | "city"
  | "state"
  | "country"
  | "tourId"
  | "timezone"
  | "lockTime"
  | "lockTimeOverride"
  | "isComplete"
>

export type ShowSyncResult =
  "created" | "updated" | "unchanged" | "skippedComplete" | "skippedCustomTour"

/** How many shows a sync produced of each result. */
export type ShowSyncCounts = Record<ShowSyncResult, number>

export function emptyShowSyncCounts(): ShowSyncCounts {
  return {
    created: 0,
    updated: 0,
    unchanged: 0,
    skippedComplete: 0,
    skippedCustomTour: 0,
  }
}

/** Normalizes a phish.net show date to midnight UTC, the key shows are stored under. */
export function toShowDate(showdate: string): Date {
  const showDate = new Date(showdate)
  showDate.setUTCHours(0, 0, 0, 0)
  return showDate
}

/**
 * Creates or updates one show from phish.net data. Shared by the sync-tours
 * cron and `npm run db:sync-tours` so they can't drift apart.
 *
 * - Shows already complete are never touched: scoring owns them from then on.
 * - Shows on a custom (non phish.net) tour are left alone.
 * - `isComplete` is never written; the scoring cron marks shows complete once
 *   the encore grace period ends, and new shows start out incomplete.
 * - `setCount` is never written; admins own it.
 * - The lock time comes from `computeLockTime()`, so a `lockTimeOverride`
 *   survives re-syncs.
 */
export async function syncShow(
  db: Pick<PrismaClient, "show">,
  show: SyncShowData,
  tourId: string,
  existingShow: ExistingSyncShow | null | undefined
): Promise<ShowSyncResult> {
  if (existingShow?.isComplete) return "skippedComplete"

  if (existingShow?.tourId && !existingShow.tourId.startsWith("phishnet-")) {
    return "skippedCustomTour"
  }

  const showDate = toShowDate(show.showdate)
  const timezone = getTimezoneForLocation(show.state)
  // Comparing the stored lockTime against this (rather than skipping the
  // check when an override is set) also self-heals the rare case where
  // lockTime and lockTimeOverride have drifted apart.
  const lockTime = computeLockTime({
    showDate,
    timezone,
    state: show.state,
    lockTimeOverride: existingShow?.lockTimeOverride ?? null,
  })

  const data = {
    venue: show.venue,
    city: show.city,
    state: show.state,
    country: show.country,
    tourId,
    timezone,
    lockTime,
  }

  if (!existingShow) {
    await withRetry(
      async () => db.show.create({ data: { showDate, ...data } }),
      { operationName: `create show ${show.venue}` }
    )
    return "created"
  }

  const needsUpdate =
    existingShow.venue !== data.venue ||
    existingShow.city !== data.city ||
    existingShow.state !== data.state ||
    existingShow.country !== data.country ||
    existingShow.tourId !== data.tourId ||
    existingShow.timezone !== data.timezone ||
    existingShow.lockTime?.getTime() !== lockTime.getTime()

  if (!needsUpdate) return "unchanged"

  await withRetry(async () => db.show.update({ where: { showDate }, data }), {
    operationName: `update show ${show.venue}`,
  })
  return "updated"
}
