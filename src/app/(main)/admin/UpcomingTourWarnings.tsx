import Link from "next/link"
import { formatDistance } from "date-fns"
import { AlertTriangle } from "lucide-react"
import type { UpcomingTourWarning } from "@/lib/tour-status"

interface UpcomingTourWarningsProps {
  warnings: UpcomingTourWarning[]
  now: Date
  /** Links each warning to /admin/tours; off on that page itself */
  linkToTours?: boolean
}

/** Upcoming tours whose shows lock soon and need activating. */
export function UpcomingTourWarnings({
  warnings,
  now,
  linkToTours = false,
}: UpcomingTourWarningsProps) {
  if (warnings.length === 0) return null

  return (
    <div
      role="alert"
      className="space-y-2 rounded-lg border-2 border-amber-500/40 bg-amber-500/10 p-4"
    >
      {warnings.map((warning) => {
        const when = formatDistance(warning.lockTime, now, { addSuffix: true })
        const locked = warning.lockTime.getTime() <= now.getTime()
        return (
          <p key={warning.id} className="flex gap-2 text-sm text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-400" />
            <span>
              <strong className="text-amber-100">{warning.name}</strong> is
              still upcoming, and a show {locked ? "locked" : "locks"} {when}.
              Activate it to put it on the leaderboard and keep its shows
              scored.{" "}
              {linkToTours && (
                <Link href="/admin/tours" className="underline">
                  Go to Tours
                </Link>
              )}
            </span>
          </p>
        )
      })}
    </div>
  )
}
