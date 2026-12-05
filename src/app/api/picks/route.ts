import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { z } from "zod"
import { withRetry } from "@/lib/db-retry"
import { checkPicks, savePicks } from "@/lib/submissions"
import { submitPicksSchema } from "./schema"

// GET - Get user's submission for a show
export async function GET(request: NextRequest) {
  try {
    const session = await auth()
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const { searchParams } = new URL(request.url)
    const showId = searchParams.get("showId")

    if (!showId) {
      return NextResponse.json({ error: "showId is required" }, { status: 400 })
    }

    const submission = await withRetry(
      () =>
        prisma.submission.findUnique({
          where: {
            userId_showId: {
              userId: session.user.id,
              showId,
            },
          },
          include: {
            picks: {
              include: {
                song: true,
              },
            },
            show: true,
          },
        }),
      { operationName: "find submission" }
    )

    return NextResponse.json({ submission })
  } catch (error) {
    console.error("Error fetching picks:", error)
    return NextResponse.json(
      { error: "Failed to fetch picks" },
      { status: 500 }
    )
  }
}

// POST - Submit picks for a show
export async function POST(request: NextRequest) {
  try {
    const session = await auth()
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const body = await request.json()
    const { showId, picks } = submitPicksSchema.parse(body)

    const show = await withRetry(
      () => prisma.show.findUnique({ where: { id: showId } }),
      { operationName: "find show for picks" }
    )

    if (!show) {
      return NextResponse.json({ error: "Show not found" }, { status: 404 })
    }

    const check = await checkPicks(show, picks)
    if (check.status === "locked") {
      return NextResponse.json(
        { error: "Picks for this show are locked." },
        { status: 400 }
      )
    }
    if (check.status === "invalid") {
      return NextResponse.json({ error: check.error }, { status: 400 })
    }

    const { submission, created } = await savePicks(
      session.user.id,
      showId,
      picks
    )

    return NextResponse.json({
      success: true,
      submission,
      message: created
        ? "Picks submitted successfully!"
        : "Picks updated successfully!",
    })
  } catch (error) {
    console.error("Error submitting picks:", error)

    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0].message },
        { status: 400 }
      )
    }

    return NextResponse.json(
      { error: "Failed to submit picks" },
      { status: 500 }
    )
  }
}
