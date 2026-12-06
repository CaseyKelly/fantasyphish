import { NextRequest, NextResponse } from "next/server"
import { requireAdmin } from "@/lib/require-admin"
import { scoreShow } from "@/lib/show-scoring"
import { isShowId } from "@/lib/show-id"

export async function POST(request: NextRequest) {
  try {
    const guard = await requireAdmin()
    if (guard instanceof NextResponse) return guard

    let showId: unknown
    try {
      ;({ showId } = await request.json())
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
    }

    if (!isShowId(showId)) {
      return NextResponse.json({ error: "showId is required" }, { status: 400 })
    }

    const result = await scoreShow(showId, {
      finalize: true,
      logPrefix: "[Admin:FinalizeShow]",
    })

    switch (result.status) {
      case "not_found":
        return NextResponse.json({ error: "Show not found" }, { status: 404 })
      case "already_final":
        return NextResponse.json(
          { error: "Show is already final" },
          { status: 400 }
        )
      case "no_setlist":
        return NextResponse.json(
          { error: "No setlist data available yet" },
          { status: 400 }
        )
    }

    // showId passed isShowId(), so it's safe to log
    console.log(
      `[Admin:FinalizeShow] ✓ Show ${showId} finalized (${result.submissionsUpdated}/${result.submissionsProcessed} submissions finalized)`
    )

    return NextResponse.json({
      success: true,
      ...result,
    })
  } catch (error) {
    console.error("[Admin:FinalizeShow] Error finalizing show:", error)
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to finalize show",
      },
      { status: 500 }
    )
  }
}
