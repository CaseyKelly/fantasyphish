"use client"

import type { ComponentProps } from "react"
import { SongPicker } from "@/components/SongPicker"
import { LiveBadge } from "@/components/LiveBadge"
import { useShowLock } from "@/hooks/useShowLock"
import {
  getTimezoneAbbr,
  parseUTCDate,
  formatTimeOfDay,
} from "@/lib/date-utils"

type CurrentPickClientProps = ComponentProps<typeof SongPicker> & {
  lockTime: string
  timezone: string | null
  tourName: string | null
}

/** The current show's picker, under a header with its tour and lock time. */
export function CurrentPickClient({
  lockTime,
  timezone,
  tourName,
  isLocked,
  ...props
}: CurrentPickClientProps) {
  const locked = useShowLock({ isLocked, lockTime })
  const { show } = props

  return (
    <div className="space-y-6 pb-8">
      <div className="text-center mb-4">
        <h1 className="text-3xl font-bold font-display text-white mb-2">
          {locked ? "Show In Progress" : "Make Your Picks"}
        </h1>
        {locked && <LiveBadge />}
        {tourName && <p className="text-slate-400 mb-2">{tourName}</p>}
        <p className="text-gray-400 mb-2">
          {show.venue} • {show.city}
          {show.state && `, ${show.state}`} •{" "}
          {parseUTCDate(show.showDate, "MMMM d, yyyy")}
        </p>
        {!locked && timezone && (
          <p className="text-sm text-gray-500">
            Picks lock at {formatTimeOfDay(new Date(lockTime), timezone)}{" "}
            {getTimezoneAbbr(timezone)} on{" "}
            {parseUTCDate(show.showDate, "MMM d")}
          </p>
        )}
      </div>

      <SongPicker {...props} isLocked={locked} hideHeader={true} />
    </div>
  )
}
