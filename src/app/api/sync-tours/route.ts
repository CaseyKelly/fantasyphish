import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { syncPhishNetTours } from "@/lib/tour-sync"
import { shouldRunCronJobs } from "@/lib/cron-helpers"
import { CRON_MONITORS, runMonitoredCron } from "@/lib/cron-monitor"

const PHISHNET_API_BASE = "https://api.phish.net/v5"

interface PhishNetShow {
  showid: number
  showdate: string
  venue: string
  city: string
  state: string
  country: string
  tour_name: string
  tourid: number
  artistid: number
  artist_name: string
}

interface PhishNetResponse<T> {
  error: boolean
  error_message: string
  data: T
}

async function fetchShowsByYear(year: number): Promise<PhishNetShow[]> {
  const apiKey = process.env.PHISHNET_API_KEY
  if (!apiKey) {
    throw new Error("PHISHNET_API_KEY is not set")
  }

  console.log(`[Sync Tours] Fetching shows for year ${year}...`)
  const response = await fetch(
    `${PHISHNET_API_BASE}/shows/showyear/${year}.json?apikey=${apiKey}`,
    { cache: "no-store" }
  )

  if (!response.ok) {
    throw new Error(`API error: ${response.status} ${response.statusText}`)
  }

  const json: PhishNetResponse<PhishNetShow[]> = await response.json()

  if (json.error) {
    throw new Error(`API error: ${json.error_message}`)
  }

  return json.data || []
}

async function syncYear(year: number): Promise<{
  tours: number
  shows: number
  toursCreated: number
  toursUpdated: number
  showsCreated: number
  showsUpdated: number
  showsSkipped: number
  showsSkippedComplete: number
}> {
  console.log(`[Sync Tours] Starting sync for year ${year}`)

  const allShows = await fetchShowsByYear(year)
  console.log(`[Sync Tours] Fetched ${allShows.length} total shows`)

  const { tours, shows, toursCreated, toursUpdated, showCounts } =
    await syncPhishNetTours(prisma, allShows)

  const {
    created: showsCreated,
    updated: showsUpdated,
    skippedComplete: showsSkippedComplete,
  } = showCounts
  // The response keeps one "skipped" count for unchanged and custom-tour shows
  const showsSkipped = showCounts.unchanged + showCounts.skippedCustomTour

  console.log(
    `[Sync Tours] Year ${year} summary: ${toursCreated} tours created, ${toursUpdated} tours updated, ${showsCreated} shows created, ${showsUpdated} shows updated, ${showsSkipped} shows skipped (unchanged), ${showsSkippedComplete} shows skipped (already scored)`
  )

  return {
    tours,
    shows,
    toursCreated,
    toursUpdated,
    showsCreated,
    showsUpdated,
    showsSkipped,
    showsSkippedComplete,
  }
}

export async function POST(request: Request) {
  console.log(`[Sync Tours] Cron job started at ${new Date().toISOString()}`)

  return runMonitoredCron(
    request,
    "[Sync Tours]",
    CRON_MONITORS.syncTours,
    syncTours
  )
}

async function syncTours(): Promise<NextResponse> {
  const startTime = Date.now()

  try {
    console.log("[Sync Tours] Authorization successful")

    // Check if cron jobs should run (only when tours are active)
    const { shouldRun, reason } = await shouldRunCronJobs()
    if (!shouldRun) {
      console.log(`[Sync Tours] Skipping: ${reason}`)
      return NextResponse.json({ skipped: true, reason }, { status: 200 })
    }

    console.log("[Sync Tours] Active tours found, proceeding with tour sync")

    const currentYear = new Date().getFullYear()
    const nextYear = currentYear + 1

    console.log(`[Sync Tours] Syncing years: ${currentYear}, ${nextYear}`)

    // Sync both years
    const currentYearResult = await syncYear(currentYear)
    const nextYearResult = await syncYear(nextYear)

    const duration = Date.now() - startTime

    const summary = {
      success: true,
      duration: `${duration}ms`,
      years: [
        {
          year: currentYear,
          tours: currentYearResult.tours,
          shows: currentYearResult.shows,
          toursCreated: currentYearResult.toursCreated,
          toursUpdated: currentYearResult.toursUpdated,
          showsCreated: currentYearResult.showsCreated,
          showsUpdated: currentYearResult.showsUpdated,
          showsSkipped: currentYearResult.showsSkipped,
          showsSkippedComplete: currentYearResult.showsSkippedComplete,
        },
        {
          year: nextYear,
          tours: nextYearResult.tours,
          shows: nextYearResult.shows,
          toursCreated: nextYearResult.toursCreated,
          toursUpdated: nextYearResult.toursUpdated,
          showsCreated: nextYearResult.showsCreated,
          showsUpdated: nextYearResult.showsUpdated,
          showsSkipped: nextYearResult.showsSkipped,
          showsSkippedComplete: nextYearResult.showsSkippedComplete,
        },
      ],
      totalTours: currentYearResult.tours + nextYearResult.tours,
      totalShows: currentYearResult.shows + nextYearResult.shows,
      totalToursCreated:
        currentYearResult.toursCreated + nextYearResult.toursCreated,
      totalToursUpdated:
        currentYearResult.toursUpdated + nextYearResult.toursUpdated,
      totalShowsCreated:
        currentYearResult.showsCreated + nextYearResult.showsCreated,
      totalShowsUpdated:
        currentYearResult.showsUpdated + nextYearResult.showsUpdated,
      totalShowsSkipped:
        currentYearResult.showsSkipped + nextYearResult.showsSkipped,
      totalShowsSkippedComplete:
        currentYearResult.showsSkippedComplete +
        nextYearResult.showsSkippedComplete,
    }

    console.log(`[Sync Tours] ✓ Sync complete in ${duration}ms`)
    console.log(
      `[Sync Tours] Summary: ${summary.totalShows} shows across ${summary.totalTours} tours (${summary.totalShowsCreated} created, ${summary.totalShowsUpdated} updated, ${summary.totalShowsSkipped} skipped unchanged, ${summary.totalShowsSkippedComplete} skipped already scored)`
    )

    return NextResponse.json(summary)
  } catch (error) {
    const duration = Date.now() - startTime
    console.error(`[Sync Tours] ✗ Error after ${duration}ms:`, error)

    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
        duration: `${duration}ms`,
      },
      { status: 500 }
    )
  }
}

// GET endpoint - Vercel cron jobs use GET requests
// This is the main entry point for the cron job
export async function GET(request: Request) {
  // Vercel cron makes GET requests, so we handle the sync here
  // Just delegate to POST handler
  return POST(request)
}
