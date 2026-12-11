import { Check, Circle, X } from "lucide-react"
import type { PickOutcome } from "@/lib/pick-view"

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
  const { icon: Icon, color, name } = MARK[outcome]
  const label = outcome === "pending" ? name : `${name}, ${pointsText(points)}`

  return (
    <span
      className={`inline-flex items-center gap-1 font-semibold shrink-0 ${color}`}
    >
      <Icon aria-hidden="true" className="h-3 w-3" />
      {outcome !== "pending" && (
        <span aria-hidden="true">{points > 0 ? `+${points}` : points}</span>
      )}
      <span className="sr-only">{label}</span>
    </span>
  )
}
