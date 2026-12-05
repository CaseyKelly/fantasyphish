import { Prisma } from "@prisma/client"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { withRetry } from "@/lib/db-retry"
import {
  MAX_SET_COUNT,
  MIN_SET_COUNT,
  PICK_TYPES,
  validatePicks,
  type PickInput,
} from "@/lib/pick-rules"
import { isShowLocked, type LockableShow } from "@/lib/show-lock"

// The only way a player's picks are saved (terms are defined in CONTEXT.md).
// Both /api/picks and guest registration check picks with checkPicks() and
// save them with savePicks().

/** The shape of the picks a request sends; `checkPicks()` checks the rules. */
export const picksSchema = z.array(
  z.object({
    songId: z.string(),
    pickType: z.enum(PICK_TYPES),
    openerSet: z
      .number()
      .int()
      .min(MIN_SET_COUNT)
      .max(MAX_SET_COUNT)
      .nullable()
      .optional(),
  })
)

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

/** A submission with its picks' songs and its show, as `savePicks()` returns it. */
export const submissionInclude = {
  picks: { include: { song: true } },
  show: true,
} satisfies Prisma.SubmissionInclude

export type SavedSubmission = Prisma.SubmissionGetPayload<{
  include: typeof submissionInclude
}>

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  )
}

/**
 * Save a player's picks for a show in its own transaction, replacing any
 * they saved before, all or nothing. `created` says whether this was their
 * first save. Check the picks with `checkPicks()` first.
 */
export async function savePicks(
  userId: string,
  showId: string,
  picks: PickInput[]
): Promise<{ submission: SavedSubmission; created: boolean }> {
  const save = () =>
    withRetry(
      () =>
        prisma.$transaction(async (tx) => {
          const existing = await tx.submission.findUnique({
            where: { userId_showId: { userId, showId } },
            select: { id: true },
          })
          const submission = await writePicks(tx, userId, showId, picks)
          return { submission, created: !existing }
        }),
      { operationName: "save picks" }
    )

  try {
    return await save()
  } catch (error) {
    // Two first saves at once can both try to create the submission. The
    // loser's transaction rolls back; trying again finds the winner's and
    // replaces its picks.
    if (!isUniqueViolation(error)) throw error
    return save()
  }
}

/**
 * `savePicks()` inside a transaction already open (guest registration
 * creates the player in the same one).
 */
export async function writePicks(
  tx: Prisma.TransactionClient,
  userId: string,
  showId: string,
  picks: PickInput[]
): Promise<SavedSubmission> {
  const { id } = await tx.submission.upsert({
    where: { userId_showId: { userId, showId } },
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

  return tx.submission.findUniqueOrThrow({
    where: { id },
    include: submissionInclude,
  })
}
