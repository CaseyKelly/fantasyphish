import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { withRetry } from "@/lib/db-retry"
import { validatePicks, type PickInput } from "@/lib/pick-rules"
import { isShowLocked, type LockableShow } from "@/lib/show-lock"

// The only way a player's picks are saved (terms are defined in CONTEXT.md).
// Both /api/picks and guest registration check picks with checkPicks() and
// save them with savePicks().

export type PickCheck =
  { status: "ok" } | { status: "locked" } | { status: "invalid"; error: string }

/**
 * Whether these picks can be saved for this show: not once it has locked,
 * and only if they follow the pick rules for its set count and every song
 * is in the catalog. The lock comes first, so a locked show says so
 * whatever was sent.
 */
export async function checkPicks(
  show: LockableShow & { setCount: number },
  picks: PickInput[]
): Promise<PickCheck> {
  if (await isShowLocked(show)) return { status: "locked" }

  const error = validatePicks(picks, show.setCount)
  if (error) return { status: "invalid", error }

  // validatePicks() already rejected duplicates, so every id is distinct
  const songIds = picks.map((pick) => pick.songId)
  const known = await withRetry(
    () => prisma.song.count({ where: { id: { in: songIds } } }),
    { operationName: "count picked songs" }
  )
  if (known !== songIds.length) {
    return { status: "invalid", error: "Unknown song" }
  }

  return { status: "ok" }
}

const submissionInclude = {
  picks: { include: { song: true } },
  show: true,
} satisfies Prisma.SubmissionInclude

export type SavedSubmission = Prisma.SubmissionGetPayload<{
  include: typeof submissionInclude
}>

/**
 * Save a player's picks for a show, replacing any they saved before, all or
 * nothing. Pass `tx` to save inside a transaction already open (guest
 * registration creates the player in the same one). Check the picks with
 * `checkPicks()` first.
 */
export async function savePicks(
  userId: string,
  showId: string,
  picks: PickInput[],
  tx?: Prisma.TransactionClient
): Promise<{ submission: SavedSubmission; created: boolean }> {
  if (!tx) {
    return withRetry(
      () => prisma.$transaction((tx) => savePicks(userId, showId, picks, tx)),
      { operationName: "save picks" }
    )
  }

  const where = { userId_showId: { userId, showId } }
  const existing = await tx.submission.findUnique({
    where,
    select: { id: true },
  })
  // An upsert, so two first saves at once both land on one submission
  const { id } = await tx.submission.upsert({
    where,
    create: { userId, showId },
    update: {},
    select: { id: true },
  })

  await tx.pick.deleteMany({ where: { submissionId: id } })
  await tx.pick.createMany({
    data: picks.map((pick) => ({
      submissionId: id,
      songId: pick.songId,
      pickType: pick.pickType,
      // Only opener picks carry a set; a missing one means set 1
      openerSet: pick.pickType === "OPENER" ? (pick.openerSet ?? 1) : null,
    })),
  })

  const submission = await tx.submission.findUniqueOrThrow({
    where: { id },
    include: submissionInclude,
  })
  return { submission, created: !existing }
}
