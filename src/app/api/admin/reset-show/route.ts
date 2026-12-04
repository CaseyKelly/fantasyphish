import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { isAdminFeaturesEnabled } from "@/lib/env"
import { Prisma } from "@prisma/client"
import { isShowId } from "@/lib/show-id"

export async function POST(request: NextRequest) {
  try {
    // Check admin auth
    const session = await auth()
    if (
      !session?.user?.id ||
      !session.user.isAdmin ||
      !isAdminFeaturesEnabled()
    ) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const { showId } = await request.json()

    if (!isShowId(showId)) {
      return NextResponse.json({ error: "showId is required" }, { status: 400 })
    }

    // Get show with submissions
    const show = await prisma.show.findUnique({
      where: { id: showId },
      include: {
        submissions: {
          include: {
            picks: true,
          },
        },
      },
    })

    if (!show) {
      return NextResponse.json({ error: "Show not found" }, { status: 404 })
    }

    // Logged from the stored show, not the request body
    console.log(`[Admin] Resetting show ${show.id}`)

    // Reset all picks
    for (const submission of show.submissions) {
      await prisma.pick.updateMany({
        where: { submissionId: submission.id },
        data: {
          wasPlayed: null,
          pointsEarned: 0,
        },
      })

      // Reset submission
      await prisma.submission.update({
        where: { id: submission.id },
        data: {
          totalPoints: 0,
          lastSongCount: 0,
          isScored: false,
        },
      })
    }

    // Back to locked and not started, so scoring starts over. This is the
    // only way a final show stops being final.
    await prisma.show.update({
      where: { id: showId },
      data: {
        setlistJson: Prisma.DbNull,
        lastScoredAt: null,
        lastSongAt: null,
        isComplete: false,
        fetchedAt: null,
      },
    })

    console.log(
      `[Admin] ✓ Reset ${show.submissions.length} submissions for show ${show.id}`
    )

    return NextResponse.json({
      success: true,
      message: "Show reset successfully",
      submissionsReset: show.submissions.length,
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
