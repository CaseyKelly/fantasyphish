import { Check, Circle, X } from "lucide-react"
import type { PickOutcome } from "@/lib/pick-view"

// How a pick's outcome looks on every page that draws picks (terms are
// defined in CONTEXT.md). Pages lay out the pick; this is the mark after it.

const ICON: Record<PickOutcome, typeof Check> = {
  pending: Circle,
  missed: X,
  played: Check,
  slotHit: Check,
}

const COLOR: Record<PickOutcome, string> = {
  pending: "text-slate-400",
  missed: "text-red-400",
  played: "text-green-400",
  slotHit: "text-green-400",
}

const NAME: Record<PickOutcome, string> = {
  pending: "Pending",
  missed: "Missed",
  played: "Played",
  slotHit: "Slot hit",
}

function pointsText(points: number): string {
  return `${points} ${points === 1 ? "point" : "points"}`
}

/** The outcome's icon and points, with the outcome spelled out for screen readers. */
export function PickOutcomeMark({
  outcome,
  points,
}: {
  outcome: PickOutcome
  points: number
}) {
  const Icon = ICON[outcome]
  const label =
    outcome === "pending"
      ? NAME.pending
      : `${NAME[outcome]}, ${pointsText(points)}`

  return (
    <span
      className={`inline-flex items-center gap-1 font-semibold shrink-0 ${COLOR[outcome]}`}
    >
      <Icon aria-hidden="true" className="h-3 w-3" />
      {outcome !== "pending" && (
        <span aria-hidden="true">{points > 0 ? `+${points}` : points}</span>
      )}
      <span className="sr-only">{label}</span>
    </span>
  )
}
