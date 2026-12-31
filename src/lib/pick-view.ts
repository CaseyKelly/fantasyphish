import {
  getOpenerLabel,
  getOpenerSet,
  isSlotHit,
  type PickTypeName,
} from "@/lib/pick-rules"

// A player's picks for one show, ready to draw (terms are defined in
// CONTEXT.md). The server builds one for every page that shows a player's
// picks, so pages never work out a pick's outcome, label or order
// themselves. No server imports: client components use the types.

/** Where a pick stands in its show. A slot hit is also played. */
export type PickOutcome = "pending" | "missed" | "played" | "slotHit"

export interface PickRow {
  id: string
  songName: string
  /** "Set 2 Opener", "Opener" on a one-set show, "Encore" or "Regular" */
  label: string
  outcome: PickOutcome
  /** What the pick has earned so far: 0 until it's played */
  points: number
}

export interface PickView {
  /** One per set, in set order */
  openers: PickRow[]
  encore: PickRow | null
  /** By song name */
  regulars: PickRow[]
  /** The submission's total, null until it's first scored */
  totalPoints: number | null
}

/** The view of a player with no submission for the show. */
export const EMPTY_PICK_VIEW: PickView = {
  openers: [],
  encore: null,
  regulars: [],
  totalPoints: null,
}

/** The fields of a saved pick the view needs. */
export interface ViewablePick {
  id: string
  pickType: PickTypeName
  openerSet: number | null
  wasPlayed: boolean | null
  pointsEarned: number | null
  song: { name: string }
}

/**
 * A submission's picks as every page draws them: grouped by slot, each
 * with its label, outcome and points. Outcomes come from what scoring
 * stored (`Pick.wasPlayed`), so the view always agrees with the totals.
 */
export function pickView(
  submission: { totalPoints: number | null; picks: ViewablePick[] },
  show: { setCount: number }
): PickView {
  const row = (pick: ViewablePick): PickRow => ({
    id: pick.id,
    songName: pick.song.name,
    label: pickLabel(pick, show.setCount),
    outcome: pickOutcome(pick),
    points: pick.pointsEarned ?? 0,
  })

  const { picks } = submission
  const encore = picks.find((p) => p.pickType === "ENCORE")

  return {
    openers: picks
      .filter((p) => p.pickType === "OPENER")
      .sort((a, b) => getOpenerSet(a) - getOpenerSet(b))
      .map(row),
    encore: encore ? row(encore) : null,
    regulars: picks
      .filter((p) => p.pickType === "REGULAR")
      .sort((a, b) => a.song.name.localeCompare(b.song.name))
      .map(row),
    totalPoints: submission.totalPoints,
  }
}

function pickLabel(pick: ViewablePick, setCount: number): string {
  if (pick.pickType === "OPENER") {
    return getOpenerLabel(pick.openerSet, setCount)
  }
  return pick.pickType === "ENCORE" ? "Encore" : "Regular"
}

function pickOutcome(pick: ViewablePick): PickOutcome {
  if (pick.wasPlayed === null) return "pending"
  if (!pick.wasPlayed) return "missed"
  return isSlotHit(pick) ? "slotHit" : "played"
}

/**
 * Whether an opener or encore pick (`hasSlot`) was played outside its slot,
 * for the regular point. A regular pick has no slot to miss.
 */
export function isPlayedElsewhere(
  outcome: PickOutcome,
  hasSlot: boolean
): boolean {
  return hasSlot && outcome === "played"
}

/** Every pick in a view: openers, then the encore, then regular picks. */
export function pickRows(view: PickView): PickRow[] {
  return [
    ...view.openers,
    ...(view.encore ? [view.encore] : []),
    ...view.regulars,
  ]
}
