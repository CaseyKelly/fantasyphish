import { NextResponse } from "next/server"
import { shouldRunCronJobs } from "@/lib/cron-helpers"
import { findShowsToScore, scoreShow } from "@/lib/show-scoring"
import { CRON_MONITORS, runMonitoredCron } from "@/lib/cron-monitor"

// Force dynamic rendering and disable caching
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

// This endpoint is called by the cron job to score shows progressively
export async function POST(request: Request) {
  const startTime = Date.now()
  console.log(`[Score:POST] ========================================`)
  console.log(`[Score:POST] Cron job started at ${new Date().toISOString()}`)
  console.log(
    `[Score:POST] Request headers: ${JSON.stringify(
      Object.fromEntries(
        [...request.headers.entries()].filter(
          ([name]) => name.toLowerCase() !== "authorization"
        )
      )
    )}`
  )

  return runMonitoredCron(request, "[Score:POST]", CRON_MONITORS.score, () =>
    scoreShows(startTime)
  )
}

async function scoreShows(startTime: number): Promise<NextResponse> {
  try {
    console.log("[Score:POST] Authorization successful")

    // Check if cron jobs should run (only when tours are active)
    let shouldRunResult: { shouldRun: boolean; reason?: string }
    try {
      shouldRunResult = await shouldRunCronJobs()
    } catch (dbError) {
      const msg = dbError instanceof Error ? dbError.message : String(dbError)
      const isConnectionError =
        msg.includes("Can't reach database server") ||
        msg.includes("Connection") ||
        msg.includes("P1001") ||
        msg.includes("ECONNREFUSED") ||
        msg.includes("ETIMEDOUT") ||
        msg.includes("Error in PostgreSQL connection")
      if (!isConnectionError) throw dbError
      console.error(
        `[Score:POST] Database unreachable during shouldRunCronJobs check: ${msg}`
      )
      return NextResponse.json(
        { skipped: true, reason: "database_unavailable" },
        { status: 200 }
      )
    }
    const { shouldRun, reason } = shouldRunResult
    if (!shouldRun) {
      console.log(`[Score:POST] Skipping: ${reason}`)
      return NextResponse.json({ skipped: true, reason }, { status: 200 })
    }

    console.log("[Score:POST] Active tours found, proceeding with scoring")

    // Locked shows that aren't final yet, minus any still without a setlist
    // 24 hours after lock (see showsToScoreWhere)
    const showsToScore = await findShowsToScore()

    console.log(`[Score:POST] Found ${showsToScore.length} show(s) to check`)

    const results = []

    for (const show of showsToScore) {
      const result = await scoreShow(show, { logPrefix: "[Score:POST]" })
      results.push({
        showId: show.id,
        showDate: show.showDate.toISOString().split("T")[0],
        ...result,
      })
    }

    const duration = Date.now() - startTime
    console.log(`[Score:POST] ✓ Complete in ${duration}ms`)
    console.log(
      `[Score:POST] Summary: ${results.filter((r) => r.status === "live").length} live, ${results.filter((r) => r.status === "final").length} final`
    )
    console.log(`[Score:POST] ========================================`)

    return NextResponse.json({
      success: true,
      duration: `${duration}ms`,
      showsProcessed: showsToScore.length,
      results,
    })
  } catch (error) {
    const duration = Date.now() - startTime
    console.error("[Score:POST] ✗ Error scoring shows:", error)
    console.error("[Score:POST] ✗ Error details:", {
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    })
    console.log(`[Score:POST] ========================================`)
    return NextResponse.json(
      {
        error: "Failed to score shows",
        details: error instanceof Error ? error.message : String(error),
        duration: `${duration}ms`,
      },
      { status: 500 }
    )
  }
}

// GET endpoint - Vercel cron jobs use GET requests
// This is the main entry point for the cron job
export async function GET(request: Request) {
  // Vercel cron makes GET requests, so we handle scoring here
  // Just delegate to POST handler
  return POST(request)
}
