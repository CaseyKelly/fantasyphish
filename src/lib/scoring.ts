import { PickType } from "@prisma/client"
import { POINTS, getOpenerSet } from "@/lib/pick-rules"
import { matchPick, type ParsedSetlist } from "@/lib/setlist-matching"

interface PickToScore {
  id: string
  pickType: PickType
  openerSet?: number | null
  song: {
    name: string
    slug: string
  }
}

interface ScoredPick {
  id: string
  wasPlayed: boolean | null
  pointsEarned: number
}

/**
 * A set's opener is settled once it has a first song. If it never gets
 * one, it's settled as a miss once the show has moved past it (a later set
 * or the encore started) or the show is final - e.g. a show that ends
 * after set 1 because of weather.
 */
function hasShowMovedPastSet(
  parsed: ParsedSetlist,
  setNumber: number
): boolean {
  if (parsed.encoreSongs.length > 0) return true
  return Object.keys(parsed.setOpeners).some((set) => Number(set) > setNumber)
}

/**
 * The points rule: what each pick earns against a setlist so far (see
 * `parseSetlist()`). Pure, so the same setlist always scores the same way.
 * `isFinal` settles every slot that never happened as a miss.
 */
export function scoreSubmission(
  picks: PickToScore[],
  parsed: ParsedSetlist,
  options: { isFinal?: boolean } = {}
): { scoredPicks: ScoredPick[]; totalPoints: number } {
  const scoredPicks: ScoredPick[] = []
  let totalPoints = 0

  for (const pick of picks) {
    const match = matchPick(pick, parsed.songs)
    let wasPlayed: boolean | null = null
    let pointsEarned = 0

    if (pick.pickType === "OPENER" || pick.pickType === "ENCORE") {
      // Landing in the slot (opening the picked set, or in the encore) earns
      // the full bonus. Otherwise the pick still counts like a regular pick
      // if the song is played anywhere - a slot pick is never a penalty.
      const openerSet = getOpenerSet(pick)
      const slotSettled =
        pick.pickType === "OPENER"
          ? openerSet in parsed.setOpeners ||
            Boolean(options.isFinal) ||
            hasShowMovedPastSet(parsed, openerSet)
          : parsed.encoreSongs.length > 0 || Boolean(options.isFinal)

      if (match?.inSlot) {
        wasPlayed = true
        pointsEarned = POINTS[pick.pickType]
      } else if (match) {
        wasPlayed = true
        pointsEarned = POINTS.REGULAR
      } else if (slotSettled) {
        wasPlayed = false
      }
      // Otherwise the slot hasn't happened yet, so wasPlayed stays null
    } else {
      // Regular pick - just needs to be played anywhere
      wasPlayed = match !== null
      pointsEarned = wasPlayed ? POINTS.REGULAR : 0
    }

    totalPoints += pointsEarned
    scoredPicks.push({
      id: pick.id,
      wasPlayed,
      pointsEarned,
    })
  }

  return { scoredPicks, totalPoints }
}
