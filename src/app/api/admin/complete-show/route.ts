import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { isAdminFeaturesEnabled } from "@/lib/env"
import { getSetlist } from "@/lib/phishnet"
import { scoreShow, showWithSubmissionsInclude } from "@/lib/show-scoring"
import { isShowId } from "@/lib/show-id"

export async function POST(request: NextRequest) {
  try {
    const session = await auth()
    if (
      !session?.user?.id ||
      !session.user.isAdmin ||
      !isAdminFeaturesEnabled()
    ) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    let showId: unknown
    try {
      ;({ showId } = await request.json())
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
    }

    if (!isShowId(showId)) {
      return NextResponse.json({ error: "showId is required" }, { status: 400 })
    }

    const show = await prisma.show.findUnique({
      where: { id: showId },
      include: showWithSubmissionsInclude,
    })

    if (!show) {
      return NextResponse.json({ error: "Show not found" }, { status: 404 })
    }

    // Logged from the stored show, not the request body
    console.log(`[Admin:FinalizeShow] Finalizing show ${show.id}`)

    if (show.isComplete) {
      return NextResponse.json(
        { error: "Show is already final" },
        { status: 400 }
      )
    }

    const showDateStr = show.showDate.toISOString().split("T")[0]
    const setlist = await getSetlist(showDateStr, { noCache: true })

    if (!setlist) {
      return NextResponse.json(
        { error: "No setlist data available yet" },
        { status: 400 }
      )
    }

    const result = await scoreShow(show, setlist, {
      finalize: true,
      logPrefix: "[Admin:FinalizeShow]",
    })

    console.log(
      `[Admin:FinalizeShow] ✓ Show ${show.id} finalized (${result.submissionsUpdated}/${result.submissionsProcessed} submissions finalized)`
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
