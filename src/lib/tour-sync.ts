import type { PrismaClient, Show } from "@prisma/client"
import { withRetry } from "@/lib/db-retry"
import {
  getShowsByYear,
  PHISH_ARTIST_ID,
  type PhishNetShow,
} from "@/lib/phishnet"
import { computeLockTime } from "@/lib/show-lock"
import { getTimezoneForLocation } from "@/lib/timezone"

/** The phish.net fields tour sync reads for one show. */
export type SyncShowData = Pick<
  PhishNetShow,
  "showdate" | "venue" | "city" | "state" | "country"
>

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
 * - Final shows are never touched: scoring owns them from then on.
 * - Shows on a custom (non phish.net) tour are left alone.
 * - `isComplete` is never written; only `scoreShow()` makes a show final, and
 *   new shows start out not final.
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
    existingShow.lockTime.getTime() !== lockTime.getTime()

  if (!needsUpdate) return "unchanged"

  await withRetry(async () => db.show.update({ where: { showDate }, data }), {
    operationName: `update show ${show.venue}`,
  })
  return "updated"
}

/** A show from phish.net's shows-by-year endpoint, with the tour fields sync groups by. */
export type PhishNetTourShow = SyncShowData &
  Pick<PhishNetShow, "tourid" | "tour_name" | "artistid">

export interface TourSyncResult {
  /** Phish tours in the fetch */
  tours: number
  /** Phish shows in the fetch */
  shows: number
  toursCreated: number
  toursUpdated: number
  showCounts: ShowSyncCounts
}

/**
 * Creates or updates the tours and shows in one phish.net fetch (a year of
 * shows). Shared by the sync-tours cron and `npm run db:sync-tours`.
 *
 * Each show goes through `syncShow()`. A tour's dates come from all of its
 * shows in the database, not just this fetch: a tour spanning New Year's is
 * synced once per year, and each pass would otherwise overwrite the dates
 * with only that year's shows.
 */
export async function syncPhishNetTours(
  db: Pick<PrismaClient, "show" | "tour">,
  allShows: PhishNetTourShow[]
): Promise<TourSyncResult> {
  const shows = allShows.filter((show) => show.artistid === PHISH_ARTIST_ID)
  console.log(`[Sync Tours] Filtered to ${shows.length} Phish shows`)

  const tourMap = new Map<number, { name: string; shows: PhishNetTourShow[] }>()
  for (const show of shows) {
    if (!tourMap.has(show.tourid)) {
      tourMap.set(show.tourid, { name: show.tour_name, shows: [] })
    }
    tourMap.get(show.tourid)!.shows.push(show)
  }
  console.log(`[Sync Tours] Found ${tourMap.size} tours`)

  let toursCreated = 0
  let toursUpdated = 0
  const showCounts = emptyShowSyncCounts()

  const tourIds = Array.from(tourMap.keys()).map((id) => `phishnet-${id}`)
  const existingTours = await withRetry(
    async () => db.tour.findMany({ where: { id: { in: tourIds } } }),
    { operationName: "fetch existing tours" }
  )
  const existingToursMap = new Map(existingTours.map((t) => [t.id, t]))

  const allShowDates = shows.map((show) => toShowDate(show.showdate))
  const existingShows = await withRetry(
    async () => db.show.findMany({ where: { showDate: { in: allShowDates } } }),
    { operationName: "fetch existing shows" }
  )
  const existingShowsMap = new Map(
    existingShows.map((s) => [s.showDate.getTime(), s])
  )

  for (const [tourId, tourData] of tourMap) {
    tourData.shows.sort(
      (a, b) => new Date(a.showdate).getTime() - new Date(b.showdate).getTime()
    )

    const tourIdStr = `phishnet-${tourId}`
    const existingTour = existingToursMap.get(tourIdStr)
    const fetchedStartDate = new Date(tourData.shows[0].showdate)
    const fetchedEndDate = new Date(
      tourData.shows[tourData.shows.length - 1].showdate
    )

    // Create the tour up front so its shows can reference it. Its dates are
    // finalized below, once its shows are synced.
    if (!existingTour) {
      await withRetry(
        async () =>
          db.tour.create({
            data: {
              id: tourIdStr,
              name: tourData.name,
              startDate: fetchedStartDate,
              endDate: fetchedEndDate,
            },
          }),
        { operationName: `create tour ${tourData.name}` }
      )
      toursCreated++
      console.log(`[Sync Tours]   ✓ Created tour: ${tourData.name}`)
    }

    for (const show of tourData.shows) {
      const existingShow = existingShowsMap.get(
        toShowDate(show.showdate).getTime()
      )
      showCounts[await syncShow(db, show, tourIdStr, existingShow)]++
    }

    const tourShowDates = await withRetry(
      async () =>
        db.show.aggregate({
          where: { tourId: tourIdStr },
          _min: { showDate: true },
          _max: { showDate: true },
        }),
      { operationName: `aggregate show dates for tour ${tourData.name}` }
    )
    const tourStartDate = tourShowDates._min.showDate ?? fetchedStartDate
    const tourEndDate = tourShowDates._max.showDate ?? fetchedEndDate

    const currentStartDate = existingTour?.startDate ?? fetchedStartDate
    const currentEndDate = existingTour ? existingTour.endDate : fetchedEndDate
    const tourNeedsUpdate =
      (existingTour !== undefined && existingTour.name !== tourData.name) ||
      currentStartDate.getTime() !== tourStartDate.getTime() ||
      currentEndDate?.getTime() !== tourEndDate.getTime()

    if (tourNeedsUpdate) {
      await withRetry(
        async () =>
          db.tour.update({
            where: { id: tourIdStr },
            data: {
              name: tourData.name,
              startDate: tourStartDate,
              endDate: tourEndDate,
            },
          }),
        { operationName: `update tour ${tourData.name}` }
      )
      if (existingTour) {
        toursUpdated++
        console.log(`[Sync Tours]   ✓ Updated tour: ${tourData.name}`)
      }
    } else if (existingTour) {
      console.log(`[Sync Tours]   → Skipped tour (unchanged): ${tourData.name}`)
    }
  }

  return {
    tours: tourMap.size,
    shows: shows.length,
    toursCreated,
    toursUpdated,
    showCounts,
  }
}

/** What one year's sync did, as the cron and the admin button report it. */
export interface YearSyncSummary {
  year: number
  tours: number
  shows: number
  toursCreated: number
  toursUpdated: number
  showsCreated: number
  showsUpdated: number
  /** Unchanged shows and shows on a custom tour */
  showsSkipped: number
  /** Final shows, which sync never touches */
  showsSkippedComplete: number
}

export interface TourSyncSummary {
  years: YearSyncSummary[]
  totalTours: number
  totalShows: number
  totalToursCreated: number
  totalToursUpdated: number
  totalShowsCreated: number
  totalShowsUpdated: number
  totalShowsSkipped: number
  totalShowsSkippedComplete: number
}

async function syncYear(
  db: Pick<PrismaClient, "show" | "tour">,
  year: number
): Promise<YearSyncSummary> {
  console.log(`[Sync Tours] Fetching shows for year ${year}...`)
  const allShows = await getShowsByYear(year)
  console.log(`[Sync Tours] Fetched ${allShows.length} total shows`)

  const { tours, shows, toursCreated, toursUpdated, showCounts } =
    await syncPhishNetTours(db, allShows)

  const summary: YearSyncSummary = {
    year,
    tours,
    shows,
    toursCreated,
    toursUpdated,
    showsCreated: showCounts.created,
    showsUpdated: showCounts.updated,
    showsSkipped: showCounts.unchanged + showCounts.skippedCustomTour,
    showsSkippedComplete: showCounts.skippedComplete,
  }
  console.log(
    `[Sync Tours] Year ${year} summary: ${toursCreated} tours created, ${toursUpdated} tours updated, ${summary.showsCreated} shows created, ${summary.showsUpdated} shows updated, ${summary.showsSkipped} shows skipped (unchanged), ${summary.showsSkippedComplete} shows skipped (already scored)`
  )
  return summary
}

/**
 * Syncs this year's and next year's tours and shows from phish.net. The
 * sync-tours cron and the admin "Sync from phish.net" button both run this.
 */
export async function syncCurrentAndNextYear(
  db: Pick<PrismaClient, "show" | "tour">,
  now: Date = new Date()
): Promise<TourSyncSummary> {
  const currentYear = now.getFullYear()
  console.log(`[Sync Tours] Syncing years: ${currentYear}, ${currentYear + 1}`)

  const years = [
    await syncYear(db, currentYear),
    await syncYear(db, currentYear + 1),
  ]
  const total = (key: keyof Omit<YearSyncSummary, "year">): number =>
    years.reduce((sum, y) => sum + y[key], 0)

  const summary: TourSyncSummary = {
    years,
    totalTours: total("tours"),
    totalShows: total("shows"),
    totalToursCreated: total("toursCreated"),
    totalToursUpdated: total("toursUpdated"),
    totalShowsCreated: total("showsCreated"),
    totalShowsUpdated: total("showsUpdated"),
    totalShowsSkipped: total("showsSkipped"),
    totalShowsSkippedComplete: total("showsSkippedComplete"),
  }
  console.log(
    `[Sync Tours] Summary: ${summary.totalShows} shows across ${summary.totalTours} tours (${summary.totalShowsCreated} created, ${summary.totalShowsUpdated} updated, ${summary.totalShowsSkipped} skipped unchanged, ${summary.totalShowsSkippedComplete} skipped already scored)`
  )
  return summary
}
