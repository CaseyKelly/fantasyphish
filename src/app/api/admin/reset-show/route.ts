import { NextRequest, NextResponse } from "next/server"
import { requireAdmin } from "@/lib/require-admin"
import { resetShow } from "@/lib/show-scoring"
import { isShowId } from "@/lib/show-id"

type ResetResult = NonNullable<Awaited<ReturnType<typeof resetShow>>>

function resetMessage(scored: ResetResult["scoredAfterReset"]): string {
  if (scored === "no_setlist") {
    return "Show reset, but not scored: phish.net returned no setlist. Finalize it to try again."
  }
  if (scored === "failed") {
    return "Show reset, but scoring it again failed. Finalize it to try again."
  }
  return "Show reset successfully"
}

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
      message: resetMessage(result.scoredAfterReset),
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
