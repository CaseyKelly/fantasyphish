import { NextRequest, NextResponse } from "next/server"
import { requireAdmin } from "@/lib/require-admin"
import { resetShow } from "@/lib/show-scoring"
import { isShowId } from "@/lib/show-id"

export async function POST(request: NextRequest) {
  try {
    const guard = await requireAdmin()
    if (guard instanceof NextResponse) return guard

    const { showId } = await request.json()

    if (!isShowId(showId)) {
      return NextResponse.json({ error: "showId is required" }, { status: 400 })
    }

    const result = await resetShow(showId)
    if (!result) {
      return NextResponse.json({ error: "Show not found" }, { status: 404 })
    }

    // showId passed isShowId(), so it's safe to log
    console.log(
      `[Admin] ✓ Reset ${result.submissionsReset} submissions for show ${showId}`
    )

    return NextResponse.json({
      success: true,
      message:
        result.scoredAfterReset === "no_setlist"
          ? "Show reset, but not scored: phish.net returned no setlist. Finalize it to try again."
          : "Show reset successfully",
      submissionsReset: result.submissionsReset,
      scoredAfterReset: result.scoredAfterReset,
    })
  } catch (error) {
    console.error("[Admin] Reset show error:", error)
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Reset failed",
      },
      { status: 500 }
    )
  }
}
