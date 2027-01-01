import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { withRetry } from "@/lib/db-retry"
import {
  ACHIEVEMENT_DEFINITIONS,
  STREAK_ACHIEVEMENTS,
  earnedStreakAchievements,
  type AchievementDefinition,
  type AchievementSlug,
} from "@/lib/achievements"
import { TYPE_II_JAM_SECONDS } from "@/lib/jam-game"
import { slotHitWhere } from "@/lib/pick-rules"
import { getStreaksForAllUsers } from "@/lib/streaks"

// The only way a player earns an achievement (terms are defined in
// CONTEXT.md). Every grant is idempotent and nothing here ever takes one away.

export interface AchievementGrant {
  userId: string
  /** What the player did to earn it, e.g. the show and song. */
  metadata?: Prisma.InputJsonValue
}

export interface GrantResult {
  achievement: string
  /** Players who earned it now. */
  awarded: number
  /** Players who already had it. */
  skipped: number
}

/**
 * Give an achievement to each of these players who doesn't have it yet. The
 * achievement's own row is created, or refreshed from its definition, first.
 */
export async function grantAchievement(
  achievement: AchievementSlug | AchievementDefinition,
  grants: AchievementGrant[]
): Promise<GrantResult> {
  const def: AchievementDefinition =
    typeof achievement === "string"
      ? ACHIEVEMENT_DEFINITIONS[achievement]
      : achievement
  const fields = {
    name: def.name,
    description: def.description,
    icon: def.icon,
    category: def.category,
    ...(def.metadata && {
      metadata: def.metadata as Prisma.InputJsonValue,
    }),
  }

  const row = await withRetry(
    () =>
      prisma.achievement.upsert({
        where: { slug: def.slug },
        update: fields,
        create: { slug: def.slug, ...fields },
      }),
    { operationName: `upsert achievement ${def.slug}` }
  )

  if (grants.length === 0) {
    return { achievement: def.name, awarded: 0, skipped: 0 }
  }

  const { count: awarded } = await withRetry(
    () =>
      prisma.userAchievement.createMany({
        data: grants.map(({ userId, metadata }) => ({
          userId,
          achievementId: row.id,
          metadata: metadata ?? {},
        })),
        skipDuplicates: true,
      }),
    { operationName: `award ${def.slug} to ${grants.length} user(s)` }
  )

  return { achievement: def.name, awarded, skipped: grants.length - awarded }
}

/**
 * Give one player an achievement for something they just did. Never throws:
 * a failure is logged, and the daily award-achievements cron catches it up
 * for achievements it has a rule for (see PLAYER_RULES).
 */
export async function earnAchievement(
  userId: string,
  achievement: AchievementSlug,
  metadata?: Prisma.InputJsonValue
): Promise<boolean> {
  try {
    const { awarded } = await grantAchievement(achievement, [
      { userId, metadata },
    ])
    return awarded > 0
  } catch (error) {
    console.error(
      `[EarnAchievement] Error awarding ${achievement} to user ${userId}:`,
      error
    )
    return false
  }
}

/** Achievements earned by something on the player's account. */
export type PlayerAchievement = "ICCULUS" | "SAMPLE_IN_A_JAR" | "TYPE_II"

/** Which players have earned each player achievement. */
export const PLAYER_RULES: Record<PlayerAchievement, Prisma.UserWhereInput> = {
  // Email reminders or push notifications turned on
  ICCULUS: {
    OR: [{ emailPickReminders: true }, { pushSubscriptions: { some: {} } }],
  },
  // Voted in any site poll
  SAMPLE_IN_A_JAR: { pollVotes: { some: {} } },
  // Landed one jam of TYPE_II_JAM_SECONDS or more in Stretch the Jam
  TYPE_II: {
    jamScore: { longestJam: { gte: TYPE_II_JAM_SECONDS } },
  },
}

/** Award every player achievement to everyone its rule says has earned it. */
async function awardPlayerAchievements(): Promise<GrantResult[]> {
  const results: GrantResult[] = []
  for (const [achievement, where] of Object.entries(PLAYER_RULES) as [
    PlayerAchievement,
    Prisma.UserWhereInput,
  ][]) {
    const users = await withRetry(
      () => prisma.user.findMany({ where, select: { id: true } }),
      { operationName: `find users earning ${achievement}` }
    )
    results.push(
      await grantAchievement(
        achievement,
        users.map((user) => ({ userId: user.id }))
      )
    )
  }
  return results
}

/** Achievements earned by a single pick at a show. */
export type ShowPickAchievement =
  "PERFECT_OPENER" | "PERFECT_CLOSER" | "JACKPOT"

/** Which picks earn each show-pick achievement. */
export const SHOW_PICK_RULES: Record<
  ShowPickAchievement,
  Prisma.PickWhereInput
> = {
  // Landed in its slot: an opener pick played elsewhere only earns 1 point
  PERFECT_OPENER: slotHitWhere("OPENER"),
  PERFECT_CLOSER: slotHitWhere("ENCORE"),
  // Harpua played anywhere in the show, matched by its catalog song (the
  // slug comes from phish.net) rather than by name
  JACKPOT: { wasPlayed: true, song: { slug: "harpua" } },
}

/**
 * Award every show-pick achievement its rule says a player has earned, from
 * one show's picks or (with no show) from every show. A player's metadata
 * records the earliest show among the picks checked: the show being scored
 * for an inline award, the player's first qualifying show from the cron.
 */
export async function awardShowPickAchievements(
  showId?: string
): Promise<GrantResult[]> {
  const results: GrantResult[] = []

  for (const [achievement, rule] of Object.entries(SHOW_PICK_RULES) as [
    ShowPickAchievement,
    Prisma.PickWhereInput,
  ][]) {
    const picks = await withRetry(
      () =>
        prisma.pick.findMany({
          where: {
            AND: [rule, ...(showId ? [{ submission: { showId } }] : [])],
          },
          // Earliest show first; ties within a show broken by set, then id
          orderBy: [
            { submission: { show: { showDate: "asc" } } },
            { openerSet: "asc" },
            { id: "asc" },
          ],
          select: {
            song: { select: { name: true } },
            submission: {
              select: {
                userId: true,
                show: { select: { showDate: true, venue: true } },
              },
            },
          },
        }),
      { operationName: `find picks earning ${achievement}` }
    )

    const grants = new Map<string, AchievementGrant>()
    for (const { song, submission } of picks) {
      if (grants.has(submission.userId)) continue
      grants.set(submission.userId, {
        userId: submission.userId,
        metadata: {
          showDate: submission.show.showDate.toISOString(),
          venue: submission.show.venue,
          songName: song.name,
        },
      })
    }

    results.push(await grantAchievement(achievement, [...grants.values()]))
  }

  return results
}

/**
 * Award every streak milestone a player's best streak has reached, so a
 * broken streak never takes one away.
 */
async function awardStreakMilestones(): Promise<GrantResult[]> {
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

/**
 * Award every rule-based achievement (terms are defined in CONTEXT.md) to
 * everyone who has earned it but doesn't have it yet: show-pick achievements
 * from every show, player achievements, then streak milestones. The daily
 * cron runs this, so it catches up inline awards that failed and achievements
 * added since. Streak milestones are awarded only here. Manual grants have no
 * rule, so nothing here checks them.
 */
export async function awardRuleAchievements(): Promise<{
  results: GrantResult[]
}> {
  const results = [
    ...(await awardShowPickAchievements()),
    ...(await awardPlayerAchievements()),
    ...(await awardStreakMilestones()),
  ]
  for (const r of results) {
    console.log(
      `[Achievements] ${r.achievement}: awarded ${r.awarded}, skipped ${r.skipped} already earned`
    )
  }
  return { results }
}

/**
 * Sanitize a tour name into a URL-friendly slug
 */
export function sanitizeTourName(tourName: string): string {
  return tourName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
}

const PLACEMENTS = {
  1: {
    suffix: "champion",
    title: "Champion",
    description: "1st place",
    icon: "🥇",
  },
  2: {
    suffix: "runner-up",
    title: "Runner-Up",
    description: "2nd place",
    icon: "🥈",
  },
  3: {
    suffix: "third-place",
    title: "Third Place",
    description: "3rd place",
    icon: "🥉",
  },
} as const

/**
 * Get placement suffix for achievement slug
 */
export function getPlacementSuffix(placement: 1 | 2 | 3): string {
  return PLACEMENTS[placement].suffix
}

/** The achievement for a podium rank in a tour, one per tour and rank. */
export function tourPlacementAchievement(
  tour: { id: string; name: string },
  placement: 1 | 2 | 3
): AchievementDefinition {
  const tourName = tour.name
  const { suffix, title, description, icon } = PLACEMENTS[placement]
  return {
    slug: `${sanitizeTourName(tourName)}-${suffix}`,
    name: `${tourName} ${title}`,
    description: `${description} in ${tourName}`,
    icon,
    category: "RANKING",
    metadata: { tourId: tour.id, tourName, placement },
  }
}
