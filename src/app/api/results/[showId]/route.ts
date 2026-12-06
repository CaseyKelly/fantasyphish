import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { isAdmin } from "@/lib/admin"
import { prisma } from "@/lib/prisma"
import { setlistView } from "@/lib/setlist-matching"
import { withRetry } from "@/lib/db-retry"
import { hasLockTimePassed } from "@/lib/show-lock"
import { showStatus } from "@/lib/show-state"

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ showId: string }> }
) {
  try {
    const session = await auth()
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const { showId } = await params
    const { searchParams } = new URL(request.url)
    const submissionId = searchParams.get("submissionId")

    // Only admins can look up a submission by id
    if (submissionId && !isAdmin(session)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }

    // Get show with submission(s)
    const show = await withRetry(
      () =>
        prisma.show.findUnique({
          where: { id: showId },
          include: {
            submissions: {
              where: submissionId
                ? { id: submissionId } // Admin viewing specific submission
                : { userId: session.user.id }, // User viewing their own
              include: {
                picks: {
                  include: { song: true },
                  orderBy: [
                    { pickType: "asc" },
                    { openerSet: "asc" },
                    { song: { name: "asc" } },
                  ],
                },
                user: {
                  // Include user info for admin context
                  select: { username: true },
                },
              },
            },
          },
        }),
      { operationName: "find show results" }
    )

    if (!show) {
      return NextResponse.json({ error: "Show not found" }, { status: 404 })
    }

    const submission = show.submissions[0]

    if (!submission) {
      return NextResponse.json(
        { error: "No submission found for this show" },
        { status: 404 }
      )
    }

    return NextResponse.json({
      show: {
        id: show.id,
        venue: show.venue,
        city: show.city,
        state: show.state,
        showDate: show.showDate,
        setCount: show.setCount,
        lockTime: show.lockTime,
        lastScoredAt: show.lastScoredAt,
        // Clock-only lock: this is polled, so it never calls phish.net
        status: showStatus({
          isComplete: show.isComplete,
          isLocked: hasLockTimePassed(show),
          setlistJson: show.setlistJson,
        }),
      },
      submission: {
        id: submission.id,
        totalPoints: submission.totalPoints,
        isScored: submission.isScored,
        username: submission.user.username, // Include username for admin context
        picks: submission.picks.map((pick) => ({
          id: pick.id,
          song: pick.song.name,
          pickType: pick.pickType,
          openerSet: pick.openerSet,
          wasPlayed: pick.wasPlayed,
          pointsEarned: pick.pointsEarned,
        })),
      },
      // Each setlist song marks the pick that matched it
      setlist: setlistView(show.setlistJson, submission.picks),
    })
  } catch (error) {
    console.error("Error fetching results:", error)
    return NextResponse.json(
      { error: "Failed to fetch results" },
      { status: 500 }
    )
  }
}
