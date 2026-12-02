import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import type { PhishNetSetlist } from "@/lib/phishnet"
import { stripSetlistHtml } from "@/lib/phishnet"
import { withRetry } from "@/lib/db-retry"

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

    // Only admins (including while impersonating) can look up a submission by
    // id; everyone else gets their own.
    const isAdmin =
      session.impersonating?.originalIsAdmin ?? session.user.isAdmin
    if (submissionId && !isAdmin) {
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

    // Hide test shows from non-admin users
    const isTestShow = show.venue.includes("Test Venue")
    if (isTestShow && !session.user.isAdmin) {
      return NextResponse.json({ error: "Show not found" }, { status: 404 })
    }

    const submission = show.submissions[0]

    if (!submission) {
      return NextResponse.json(
        { error: "No submission found for this show" },
        { status: 404 }
      )
    }

    // Return setlist in format expected by component
    let setlistData = null
    if (show.setlistJson) {
      const rawSetlist = show.setlistJson as unknown as PhishNetSetlist
      // Convert to format expected by React component
      setlistData = {
        setlistNotes: stripSetlistHtml(rawSetlist.setlistnotes),
        songs: rawSetlist.songs.map((song) => ({
          song: song.song,
          set: song.set,
          position: song.position,
          footnote: stripSetlistHtml(song.footnote),
        })),
      }
    }

    return NextResponse.json({
      show: {
        id: show.id,
        venue: show.venue,
        city: show.city,
        state: show.state,
        showDate: show.showDate,
        isComplete: show.isComplete,
        setCount: show.setCount,
        lockTime: show.lockTime,
        lastScoredAt: show.lastScoredAt,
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
      setlist: setlistData,
    })
  } catch (error) {
    console.error("Error fetching results:", error)
    return NextResponse.json(
      { error: "Failed to fetch results" },
      { status: 500 }
    )
  }
}
