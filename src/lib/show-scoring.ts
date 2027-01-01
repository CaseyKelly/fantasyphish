import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { getSetlist, type PhishNetSetlist } from "@/lib/phishnet"
import {
  formatSetOpeners,
  hasEncore,
  parseSetlist,
  type ParsedSetlist,
} from "@/lib/setlist-matching"
import { scoreSubmission } from "@/lib/scoring"
import { awardShowPickAchievements } from "@/lib/achievement-awards"
import { withRetry } from "@/lib/db-retry"
import { lockTimePassedWhere } from "@/lib/show-lock"
import {
  finalAt,
  isPastSetlistWait,
  isReadyToFinalize,
  nextLastSongAt,
} from "@/lib/show-state"
import { currentShowWhere } from "@/lib/schedule"
import { syncStatsAfterShow } from "@/lib/song-stats"

const showWithSubmissionsInclude = {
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

export interface ScoredShow {
  status: "final" | "live"
  showDate: string
  songCount: number
  submissionsProcessed: number
  submissionsUpdated: number
  /** Whether the songs differ from the setlist saved before */
  setlistChanged: boolean
  /** Submissions whose total is different than before */
  totalsChanged: number
  setlist: Omit<ParsedSetlist, "songs">
}

/**
 * What `scoreShow()` did: scored it (live or final), or nothing because the
 * show doesn't exist, is already final, or phish.net has no setlist yet.
 * `showDate` is the show's UTC date (YYYY-MM-DD), the one sent to phish.net.
 */
export type ScoreShowResult =
  | ScoredShow
  | { status: "already_final" | "no_setlist"; showDate: string }
  | { status: "not_found" }

/**
 * Shows the scoring cron checks: locked, and could still be the current show
 * (not final, and not stalled 24 hours past their lock time with no setlist;
 * a show that never started is left for an admin on the in-progress shows
 * page instead of being polled forever).
 */
export function showsToScoreWhere(
  now: Date = new Date()
): Prisma.ShowWhereInput {
  return { ...lockTimePassedWhere(now), ...currentShowWhere(now) }
}

/** Each show `scoreLockedShows()` checked, and what scoring it did. */
export type LockedShowResult = { showId: string } & ScoreShowResult

/**
 * Score every show the scoring cron checks (see `showsToScoreWhere()`), one
 * at a time: each is scored with a fresh setlist and made final when it's
 * time, as `scoreShow()` does. Then catch song stats up with a show that
 * became final lately (see `syncStatsAfterShow()`).
 */
export async function scoreLockedShows({
  logPrefix,
}: {
  logPrefix: string
}): Promise<{ showsProcessed: number; results: LockedShowResult[] }> {
  const shows = await withRetry(
    () =>
      prisma.show.findMany({
        where: showsToScoreWhere(new Date()),
        include: showWithSubmissionsInclude,
      }),
    { operationName: "find shows to score" }
  )
  console.log(`${logPrefix} Found ${shows.length} show(s) to check`)

  const results: LockedShowResult[] = []
  for (const show of shows) {
    results.push({ showId: show.id, ...(await scoreShow(show, { logPrefix })) })
  }

  const count = (status: string): number =>
    results.filter((r) => r.status === status).length
  console.log(
    `${logPrefix} Summary: ${count("live")} live, ${count("final")} final`
  )

  try {
    await syncStatsAfterShow({ logPrefix })
  } catch (error) {
    // Scoring is done, so this doesn't fail the run: the next one tries
    // again, and the daily song stats sync catches up anything missed here
    console.error(`${logPrefix} Song stats sync failed:`, error)
  }

  return { showsProcessed: shows.length, results }
}

/**
 * Fetches a show's setlist fresh from phish.net and scores every submission
 * against it, and makes the show final once it has gone long enough without
 * a new song (see `isReadyToFinalize()`), or right away with
 * `finalize: true` (the admin "Finalize" action). This is the only way a
 * show becomes final, so a final show always has every pick settled and
 * every submission scored. Takes a show id, or a show `scoreLockedShows()`
 * already loaded.
 *
 * A final show is left alone unless `rescore: true` (the admin "Rescore"
 * action, for a setlist phish.net corrected later). It stays final throughout,
 * and nothing changes if phish.net has no setlist.
 */
export async function scoreShow(
  showOrId: string | ShowWithSubmissions,
  options: { finalize?: boolean; rescore?: boolean; logPrefix?: string } = {}
): Promise<ScoreShowResult> {
  const logPrefix = options.logPrefix ?? "[ScoreShow]"

  const show =
    typeof showOrId === "string"
      ? await withRetry(
          () =>
            prisma.show.findUnique({
              where: { id: showOrId },
              include: showWithSubmissionsInclude,
            }),
          { operationName: `find show ${showOrId}` }
        )
      : showOrId
  if (!show) return { status: "not_found" }

  // The UTC date, so the server's timezone never shifts it a day
  const showDate = show.showDate.toISOString().split("T")[0]
  if (show.isComplete && !options.rescore) {
    return { status: "already_final", showDate }
  }

  console.log(
    `${logPrefix} Processing show ${showDate} (${show.venue}, ${show.city})`
  )

  // Never cached: the setlist grows while the show is on
  const setlist = await getSetlist(showDate, { noCache: true })
  if (!setlist) {
    console.log(`${logPrefix}   No setlist data returned from API`)
    return { status: "no_setlist", showDate }
  }

  return scoreAndSaveShow(show, showDate, setlist, {
    finalize: options.finalize ?? false,
    // Final already, so it only got past the check above to be rescored
    rescoring: show.isComplete,
    logPrefix,
  })
}

/**
 * Scores every submission against the fetched setlist and saves it all: the
 * setlist and its timing, each submission's picks and total, achievements,
 * and finally `isComplete` when the show is final.
 */
async function scoreAndSaveShow(
  show: ShowWithSubmissions,
  showDate: string,
  setlist: PhishNetSetlist,
  {
    finalize,
    rescoring,
    logPrefix,
  }: { finalize: boolean; rescoring: boolean; logPrefix: string }
): Promise<ScoredShow> {
  const parsedSetlist = parseSetlist(setlist)
  const now = new Date()

  console.log(
    `${logPrefix}   API Response: ${JSON.stringify(setlist, null, 2)}`
  )
  console.log(
    `${logPrefix}   ✓ Fetched setlist with ${parsedSetlist.allSongs.length} song(s)`
  )
  console.log(`${logPrefix}   Songs: ${parsedSetlist.allSongs.join(", ")}`)
  console.log(`${logPrefix}   Openers: ${formatSetOpeners(parsedSetlist)}`)
  console.log(
    `${logPrefix}   Encore: ${parsedSetlist.encoreSongs.length > 0 ? parsedSetlist.encoreSongs.join(", ") : "N/A"}`
  )

  const timing = {
    lastSongAt: nextLastSongAt(show, setlist, now),
    hasEncore: hasEncore(setlist),
  }
  // A show being rescored stays final
  const isFinal = rescoring || finalize || isReadyToFinalize(timing, now)

  if (rescoring) {
    console.log(`${logPrefix}   ✓ Rescoring final show (admin)`)
  } else if (finalize) {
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
  let totalsChanged = 0

  const currentSongCount = parsedSetlist.allSongs.length

  for (const submission of show.submissions) {
    // lastSongCount is each submission's own progress marker: the show's
    // lastSongAt is saved above before anyone is scored, so a run that dies
    // partway leaves setlistChanged false next time, and only this tells the
    // retry which submissions still need the new songs
    const previousSongCount = submission.lastSongCount || 0
    const hasNewSongs = currentSongCount > previousSongCount

    const { scoredPicks, totalPoints } = scoreSubmission(
      submission.picks,
      parsedSetlist,
      { isFinal }
    )

    // Only update if the setlist changed or the show is becoming final. A
    // rescore updates everyone, so repeating one that died partway finishes it
    if (
      rescoring ||
      hasNewSongs ||
      setlistChanged ||
      (isFinal && !submission.isScored)
    ) {
      // Picks and total together, so a reader never sees them disagree
      await withRetry(
        () =>
          prisma.$transaction([
            ...scoredPicks.map((scoredPick) =>
              prisma.pick.update({
                where: { id: scoredPick.id },
                data: {
                  wasPlayed: scoredPick.wasPlayed,
                  pointsEarned: scoredPick.pointsEarned,
                },
              })
            ),
            prisma.submission.update({
              where: { id: submission.id },
              data: {
                isScored: isFinal,
                totalPoints,
                lastSongCount: currentSongCount,
              },
            }),
          ]),
        { operationName: `score submission ${submission.id}` }
      )

      submissionsWithChanges++
      if (totalPoints !== submission.totalPoints) totalsChanged++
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

  if (isFinal && !rescoring) {
    await withRetry(
      async () =>
        prisma.show.update({
          where: { id: show.id },
          data: { isComplete: true },
        }),
      { operationName: `finalize show ${show.id}` }
    )
  }

  // songs is for matching picks only; callers get the names
  // oxlint-disable-next-line no-unused-vars
  const { songs, ...setlistSummary } = parsedSetlist

  return {
    status: isFinal ? "final" : "live",
    showDate,
    songCount: currentSongCount,
    submissionsProcessed,
    submissionsUpdated: submissionsWithChanges,
    setlistChanged,
    totalsChanged,
    setlist: setlistSummary,
  }
}

/**
 * Returns a show to locked and not started (terms are defined in
 * `CONTEXT.md`): every pick and total cleared and the saved setlist dropped,
 * so scoring starts over on the next run. All or nothing. The only way a
 * final show stops being final. Achievements already earned stay. Returns
 * null for an unknown show.
 *
 * With its setlist gone, a show more than 24 hours past its lock time counts
 * as stalled, which the cron skips. So that one is scored here, right after
 * the reset, and made final: left live, it would be the current show.
 * `scoredAfterReset` says how that went, null when it's the cron's job. The
 * reset has already been saved by then, so scoring that throws is reported as
 * "failed" rather than thrown: the reset stands and the show can be finalized.
 */
export async function resetShow(showId: string): Promise<{
  submissionsReset: number
  scoredAfterReset: ScoreShowResult["status"] | "failed" | null
} | null> {
  const show = await prisma.show.findUnique({
    where: { id: showId },
    select: { id: true, lockTime: true },
  })
  if (!show) return null

  const [, submissions] = await prisma.$transaction([
    prisma.pick.updateMany({
      where: { submission: { showId } },
      data: { wasPlayed: null, pointsEarned: 0 },
    }),
    prisma.submission.updateMany({
      where: { showId },
      data: { totalPoints: 0, lastSongCount: 0, isScored: false },
    }),
    prisma.show.update({
      where: { id: showId },
      data: {
        setlistJson: Prisma.DbNull,
        lastScoredAt: null,
        lastSongAt: null,
        isComplete: false,
        fetchedAt: null,
      },
    }),
  ])

  const cronSkipsIt = isPastSetlistWait({
    lockTime: show.lockTime,
    hasSetlist: false,
  })
  if (!cronSkipsIt) {
    return { submissionsReset: submissions.count, scoredAfterReset: null }
  }

  try {
    const { status } = await scoreShow(showId, { finalize: true })
    return { submissionsReset: submissions.count, scoredAfterReset: status }
  } catch (error) {
    console.error(
      `[Admin] Scoring show ${show.id} after its reset failed:`,
      error
    )
    return { submissionsReset: submissions.count, scoredAfterReset: "failed" }
  }
}
