import Link from "next/link"
import { LiveBadge } from "@/components/LiveBadge"
import type { ShowStatus } from "@/lib/show-state"

const TITLES: Record<ShowStatus, string> = {
  open: "Make Your Picks",
  locked: "Picks Locked",
  live: "Show In Progress",
  final: "Final Results",
}

interface ShowStatusHeadingProps {
  status: ShowStatus
  as?: "h1" | "h2"
  className?: string
  /** Where a final show's results are; no link without it. */
  resultsHref?: string
}

/**
 * A picker's heading for where the show is: open, locked before the first
 * song, live (with the LIVE badge) or final.
 */
export function ShowStatusHeading({
  status,
  as: Heading = "h1",
  className,
  resultsHref,
}: ShowStatusHeadingProps) {
  return (
    <>
      <Heading className={className}>{TITLES[status]}</Heading>
      {status === "live" && <LiveBadge />}
      {status === "locked" && (
        <p className="text-sm text-slate-400 mb-2">
          Live scoring starts with the first song
        </p>
      )}
      {status === "final" && resultsHref && (
        <p className="mb-2">
          <Link
            href={resultsHref}
            className="text-sm text-orange-400 hover:text-orange-300 underline"
          >
            See your results
          </Link>
        </p>
      )}
    </>
  )
}
