import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { syncCurrentAndNextYear } from "@/lib/tour-sync"
import { CRON_MONITORS, runMonitoredCron } from "@/lib/cron-monitor"

// Runs every day whether or not a tour is active: between tours it's what
// brings in the next tour as upcoming, so an admin can activate it.
async function syncTours(): Promise<NextResponse> {
  const startTime = Date.now()

  try {
    const summary = await syncCurrentAndNextYear(prisma)
    const duration = Date.now() - startTime

    console.log(`[Sync Tours] ✓ Sync complete in ${duration}ms`)
    console.log(
      `[Sync Tours] Summary: ${summary.totalShows} shows across ${summary.totalTours} tours (${summary.totalShowsCreated} created, ${summary.totalShowsUpdated} updated, ${summary.totalShowsSkipped} skipped unchanged, ${summary.totalShowsSkippedComplete} skipped already scored)`
    )

    return NextResponse.json({
      success: true,
      duration: `${duration}ms`,
      ...summary,
    })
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

export async function POST(request: Request) {
  console.log(`[Sync Tours] Cron job started at ${new Date().toISOString()}`)

  return runMonitoredCron(
    request,
    "[Sync Tours]",
    CRON_MONITORS.syncTours,
    syncTours
  )
}

export async function GET(request: Request) {
  // Vercel cron makes GET requests, so we handle the sync here
  // Just delegate to POST handler
  return POST(request)
}
