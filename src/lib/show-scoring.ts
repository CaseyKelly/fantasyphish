import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import type { PhishNetSetlist } from "@/lib/phishnet"
import { parseSetlist, type ParsedSetlist } from "@/lib/setlist-matching"
import { scoreSubmissionProgressive } from "@/lib/scoring"
import { awardShowPickAchievements } from "@/lib/achievement-awards"
import { withRetry } from "@/lib/db-retry"
import { lockTimePassedWhere } from "@/lib/show-lock"
import {
  finalAt,
  hasEncore,
  isReadyToFinalize,
  nextLastSongAt,
  setlistWaitCutoff,
} from "@/lib/show-state"

export const showWithSubmissionsInclude = {
  submissions: {
    include: {
      picks: {
        include: { song: true },
      },
    },
  },
} satisfies Prisma.ShowInclude

export type ShowWithSubmissions = Prisma.ShowGetPayload<{
  include: typeof showWithSubmissionsInclude
}>

export interface ScoreShowResult {
  status: "final" | "live"
  songCount: number
  submissionsProcessed: number
  submissionsUpdated: number
  setlist: ParsedSetlist
}

/**
 * Shows the scoring cron checks: locked, not final, and not 24 hours past
 * their lock time with no setlist (a show that never started is left for an
 * admin on the in-progress shows page instead of being polled forever).
 */
export function showsToScoreWhere(
  now: Date = new Date()
): Prisma.ShowWhereInput {
  return {
    ...lockTimePassedWhere(now),
    isComplete: false,
    NOT: {
      setlistJson: { equals: Prisma.AnyNull },
      lockTime: { lt: setlistWaitCutoff(now) },
    },
  }
}

/**
 * Scores every submission for a show against a freshly-fetched setlist, and
 * makes the show final once it has gone long enough without a new song (see
 * `isReadyToFinalize()`), or right away with `finalize: true` (the admin
 * "Finalize" action). This is the only way a show becomes final, so a final
 * show always has every pick settled and every submission scored.
 */
export async function scoreShow(
  show: ShowWithSubmissions,
  setlist: PhishNetSetlist,
  options: { finalize?: boolean; logPrefix?: string } = {}
): Promise<ScoreShowResult> {
  const logPrefix = options.logPrefix ?? "[ScoreShow]"
  const parsedSetlist = parseSetlist(setlist)
  const now = new Date()

  const timing = {
    lastSongAt: nextLastSongAt(show, setlist, now),
    hasEncore: hasEncore(setlist),
  }
  const isFinal = Boolean(options.finalize) || isReadyToFinalize(timing, now)

  if (options.finalize) {
    console.log(`${logPrefix}   ✓ Finalizing show (admin)`)
  } else if (isFinal) {
    console.log(
      `${logPrefix}   ✓ No new songs since ${timing.lastSongAt!.toISOString()} - finalizing show`
    )
  } else {
    const at = finalAt(timing)
    if (at) {
      const remainingMinutes = Math.ceil((at.getTime() - now.getTime()) / 60000)
      console.log(
        `${logPrefix}   ⏱️  Final in ${remainingMinutes}m if no more songs (${timing.hasEncore ? "encore played" : "no encore yet"})`
      )
    }
  }

  // A corrected setlist (same or fewer songs) also rescores everyone
  const setlistChanged =
    timing.lastSongAt?.getTime() !== show.lastSongAt?.getTime()

  // isComplete is written only after every submission is scored below, so
  // a failure partway through leaves the show live and the next run retries
  await withRetry(
    async () =>
      prisma.show.update({
        where: { id: show.id },
        data: {
          setlistJson: setlist as object,
          fetchedAt: now,
          lastScoredAt: now,
          lastSongAt: timing.lastSongAt,
        },
      }),
    { operationName: `update show ${show.id}` }
  )

  let submissionsProcessed = 0
  let submissionsWithChanges = 0

  for (const submission of show.submissions) {
    const previousSongCount = submission.lastSongCount || 0

    const { scoredPicks, totalPoints, currentSongCount, hasNewSongs } =
      scoreSubmissionProgressive(submission.picks, setlist, previousSongCount, {
        isFinal,
      })

    // Only update if the setlist changed or the show is becoming final
    if (hasNewSongs || setlistChanged || (isFinal && !submission.isScored)) {
      for (const scoredPick of scoredPicks) {
        await withRetry(
          async () =>
            prisma.pick.update({
              where: { id: scoredPick.id },
              data: {
                wasPlayed: scoredPick.wasPlayed,
                pointsEarned: scoredPick.pointsEarned,
              },
            }),
          { operationName: `update pick ${scoredPick.id}` }
        )
      }

      await withRetry(
        async () =>
          prisma.submission.update({
            where: { id: submission.id },
            data: {
              isScored: isFinal,
              totalPoints,
              lastSongCount: currentSongCount,
            },
          }),
        { operationName: `update submission ${submission.id}` }
      )

      submissionsWithChanges++
      console.log(
        `${logPrefix}   ✓ Updated submission ${submission.id}: ${previousSongCount} → ${currentSongCount} songs, ${totalPoints} points`
      )
    } else {
      console.log(
        `${logPrefix}   - No changes for submission ${submission.id} (${currentSongCount} songs, ${totalPoints} points)`
      )
    }

    submissionsProcessed++
  }

  console.log(
    `${logPrefix}   ✓ Processed ${submissionsProcessed} submission(s) (${submissionsWithChanges} updated)`
  )

  if (submissionsWithChanges > 0) {
    try {
      const awarded = (await awardShowPickAchievements(show.id)).reduce(
        (sum, r) => sum + r.awarded,
        0
      )
      if (awarded > 0) {
        console.log(`${logPrefix}   🏆 Awarded ${awarded} achievement(s)`)
      }
    } catch (error) {
      // The daily award-achievements cron catches up anything missed here
      console.error(
        `${logPrefix}   ⚠️  Achievement processing error:`,
        error instanceof Error ? error.message : String(error)
      )
    }
  }

  if (isFinal) {
    await withRetry(
      async () =>
        prisma.show.update({
          where: { id: show.id },
          data: { isComplete: true },
        }),
      { operationName: `finalize show ${show.id}` }
    )
  }

  return {
    status: isFinal ? "final" : "live",
    songCount: parsedSetlist.allSongs.length,
    submissionsProcessed,
    submissionsUpdated: submissionsWithChanges,
    setlist: parsedSetlist,
  }
}
