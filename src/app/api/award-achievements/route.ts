import { NextResponse } from "next/server"
import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import {
  ACHIEVEMENT_DEFINITIONS,
  STREAK_ACHIEVEMENTS,
  earnedStreakAchievements,
  type AchievementSlug,
} from "@/lib/achievements"
import {
  awardShowPickAchievements,
  grantAchievement,
  type GrantResult,
} from "@/lib/achievement-awards"
import { getStreaksForAllUsers } from "@/lib/streaks"
import { withRetry } from "@/lib/db-retry"
import { CRON_MONITORS, runMonitoredCron } from "@/lib/cron-monitor"

// Force dynamic rendering and disable caching
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

// Daily safety net: awards every achievement a player has earned but doesn't
// have yet, whether an inline award failed or the achievement is new. Show-pick
// achievements are also awarded inline as each show is scored.
export async function POST(request: Request) {
  const startTime = Date.now()
  console.log(
    `[AwardAchievements:POST] ========================================`
  )
  console.log(
    `[AwardAchievements:POST] Daily backup cron started at ${new Date().toISOString()}`
  )

  return runMonitoredCron(
    request,
    "[AwardAchievements:POST]",
    CRON_MONITORS.awardAchievements,
    () => awardAllAchievements(startTime)
  )
}

async function awardAllAchievements(startTime: number): Promise<NextResponse> {
  try {
    console.log("[AwardAchievements:POST] Authorization successful")

    const results: GrantResult[] = [
      // Opener, closer and jackpot, by the same rules scoring uses
      ...(await awardShowPickAchievements()),
      await awardToMatchingUsers("ICCULUS", {
        OR: [{ emailPickReminders: true }, { pushSubscriptions: { some: {} } }],
      }),
      await awardToMatchingUsers("SAMPLE_IN_A_JAR", {
        pollVotes: { some: {} },
      }),
      ...(await awardStreakAchievements()),
    ]

    for (const r of results) {
      console.log(
        `[AwardAchievements:POST]   ${r.achievement}: awarded ${r.awarded}, skipped ${r.skipped} already earned`
      )
    }

    const duration = Date.now() - startTime
    console.log(`[AwardAchievements:POST] ✓ Complete in ${duration}ms`)
    console.log(
      `[AwardAchievements:POST] Summary: ${results.reduce((sum, r) => sum + r.awarded, 0)} total awarded, ${results.reduce((sum, r) => sum + r.skipped, 0)} total skipped`
    )
    console.log(
      `[AwardAchievements:POST] ========================================`
    )

    return NextResponse.json({
      success: true,
      duration: `${duration}ms`,
      results,
    })
  } catch (error) {
    const duration = Date.now() - startTime
    console.error(
      "[AwardAchievements:POST] ✗ Error awarding achievements:",
      error
    )
    console.error("[AwardAchievements:POST] ✗ Error details:", {
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    })
    console.log(
      `[AwardAchievements:POST] ========================================`
    )
    return NextResponse.json(
      {
        error: "Failed to award achievements",
        details: error instanceof Error ? error.message : String(error),
        duration: `${duration}ms`,
      },
      { status: 500 }
    )
  }
}

/** Awards an achievement to every user matching `where`. */
async function awardToMatchingUsers(
  achievement: AchievementSlug,
  where: Prisma.UserWhereInput
): Promise<GrantResult> {
  const users = await withRetry(
    () => prisma.user.findMany({ where, select: { id: true } }),
    { operationName: `find users earning ${achievement}` }
  )
  return grantAchievement(
    achievement,
    users.map((user) => ({ userId: user.id }))
  )
}

/** Awards show-streak milestones from each user's best streak. */
async function awardStreakAchievements(): Promise<GrantResult[]> {
  const streaks = await getStreaksForAllUsers()

  const usersByMilestone = new Map<AchievementSlug, string[]>()
  for (const [userId, { best }] of streaks) {
    for (const key of earnedStreakAchievements(best)) {
      usersByMilestone.set(key, [...(usersByMilestone.get(key) ?? []), userId])
    }
  }

  const results: GrantResult[] = []
  for (const key of STREAK_ACHIEVEMENTS) {
    const { metadata } = ACHIEVEMENT_DEFINITIONS[key]
    results.push(
      await grantAchievement(
        key,
        (usersByMilestone.get(key) ?? []).map((userId) => ({
          userId,
          metadata,
        }))
      )
    )
  }
  return results
}

// GET endpoint - Vercel cron jobs use GET requests
// This is the main entry point for the cron job
export async function GET(request: Request) {
  // Vercel cron makes GET requests, so we handle awarding here
  // Just delegate to POST handler
  return POST(request)
}
