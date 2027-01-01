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
      rescore: true,
      logPrefix: "[Admin:RescoreShow]",
    })

    if (result.status === "not_found") {
      return NextResponse.json({ error: "Show not found" }, { status: 404 })
    }
    if (result.status === "no_setlist") {
      return NextResponse.json(
        { error: "phish.net returned no setlist. Nothing was changed." },
        { status: 502 }
      )
    }

    return NextResponse.json({ success: true, ...result })
  } catch (error) {
    console.error("[Admin:RescoreShow] Error rescoring show:", error)
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to rescore show",
      },
      { status: 500 }
    )
  }
}
