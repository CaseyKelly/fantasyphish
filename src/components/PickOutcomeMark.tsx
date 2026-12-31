import { Check, Circle, X } from "lucide-react"
import { isPlayedElsewhere, type PickOutcome } from "@/lib/pick-view"

// How a pick's outcome looks on every page that draws picks (terms are
// defined in CONTEXT.md). Pages lay out the pick; this is the mark after it.

const PLAYED = { icon: Check, color: "text-green-400" }

const MARK: Record<
  PickOutcome,
  { icon: typeof Check; color: string; name: string }
> = {
  pending: { icon: Circle, color: "text-slate-400", name: "Pending" },
  missed: { icon: X, color: "text-red-400", name: "Missed" },
  played: { ...PLAYED, name: "Played" },
  slotHit: { ...PLAYED, name: "Slot hit" },
}

// An opener or encore pick played outside its slot: yellow, so it doesn't
// read as the slot hit it missed out on
const PLAYED_ELSEWHERE = {
  icon: Check,
  color: "text-yellow-400",
  name: "Played elsewhere",
}

function pointsText(points: number): string {
  return `${points} ${points === 1 ? "point" : "points"}`
}

/** The outcome's icon and points, with the outcome spelled out for screen readers. */
export function PickOutcomeMark({
  outcome,
  points,
  hasSlot = false,
}: {
  outcome: PickOutcome
  points: number
  /** Whether it's an opener or encore pick */
  hasSlot?: boolean
}) {
  const {
    icon: Icon,
    color,
    name,
  } = isPlayedElsewhere(outcome, hasSlot) ? PLAYED_ELSEWHERE : MARK[outcome]
  const label = outcome === "pending" ? name : `${name}, ${pointsText(points)}`

  // relative keeps the sr-only label (position: absolute) from escaping the
  // leaderboard's collapsed rows and making the page taller
  return (
    <span
      className={`relative inline-flex items-center gap-1 font-semibold shrink-0 ${color}`}
    >
      <Icon aria-hidden="true" className="h-3 w-3" />
      {outcome !== "pending" && (
        <span aria-hidden="true">{points > 0 ? `+${points}` : points}</span>
      )}
      <span className="sr-only">{label}</span>
    </span>
  )
}
