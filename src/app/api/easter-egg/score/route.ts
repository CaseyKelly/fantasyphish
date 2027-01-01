import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { withRetry } from "@/lib/db-retry"
import { earnAchievement } from "@/lib/achievement-awards"
import { TYPE_II_JAM_SECONDS } from "@/lib/jam-game"
import { z } from "zod"
import { submitScoreSchema } from "./schema"

const LEADERBOARD_SIZE = 10

// GET - Top Stretch the Jam sets, plus the current user's personal best
export async function GET() {
  try {
    const session = await auth()

    const topScores = await withRetry(
      () =>
        prisma.jamScore.findMany({
          orderBy: { score: "desc" },
          take: LEADERBOARD_SIZE,
          select: {
            score: true,
            user: { select: { username: true } },
          },
        }),
      { operationName: "find jam leaderboard" }
    )

    let yourBest: number | null = null
    if (session?.user?.id) {
      const mine = await withRetry(
        () =>
          prisma.jamScore.findUnique({
            where: { userId: session.user.id },
            select: { score: true },
          }),
        { operationName: "find your jam score" }
      )
      yourBest = mine?.score ?? null
    }

    return NextResponse.json({
      leaderboard: topScores.map((entry) => ({
        username: entry.user.username,
        score: entry.score,
      })),
      yourBest,
    })
  } catch (error) {
    console.error("Error fetching jam leaderboard:", error)
    return NextResponse.json(
      { error: "Failed to fetch leaderboard" },
      { status: 500 }
    )
  }
}

// POST - Submit a finished set. The best set and the longest single jam are
// each kept only when beaten.
export async function POST(request: NextRequest) {
  try {
    const session = await auth()
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const body = await request.json()
    const { score, longestJam } = submitScoreSchema.parse(body)

    const existing = await withRetry(
      () =>
        prisma.jamScore.findUnique({
          where: { userId: session.user.id },
          select: { score: true, longestJam: true },
        }),
      { operationName: "find existing jam score" }
    )

    const isNewBest = !existing || score > existing.score
    if (existing && !isNewBest && longestJam <= existing.longestJam) {
      return NextResponse.json({ score: existing.score, isNewBest: false })
    }

    const best = {
      score: Math.max(score, existing?.score ?? 0),
      longestJam: Math.max(longestJam, existing?.longestJam ?? 0),
    }
    await withRetry(
      () =>
        prisma.jamScore.upsert({
          where: { userId: session.user.id },
          create: { userId: session.user.id, ...best },
          update: best,
        }),
      { operationName: "upsert jam score" }
    )

    let achievementAwarded = false
    if (longestJam >= TYPE_II_JAM_SECONDS) {
      achievementAwarded = await earnAchievement(session.user.id, "TYPE_II", {
        longestJam,
      })
    }

    return NextResponse.json({
      score: best.score,
      isNewBest,
      achievementAwarded,
    })
  } catch (error) {
    console.error("Error submitting jam score:", error)

    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0].message },
        { status: 400 }
      )
    }

    return NextResponse.json(
      { error: "Failed to submit score" },
      { status: 500 }
    )
  }
}
