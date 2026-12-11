"use client"

import { useEffect, useLayoutEffect, useRef } from "react"
import { useRefetchOnReturn } from "./useRefetchOnReturn"

/** How often a page showing picks refreshes while its show can still change. */
export const LIVE_REFRESH_MS = 60_000

/**
 * Keeps a page showing a player's picks current while `active` (its show
 * isn't final yet): calls `refetch` every minute, and right away when the
 * player comes back to the tab or app. Scores only change when the scoring
 * cron runs, and `refetch` reads our database, never phish.net.
 */
export function useLiveRefresh(refetch: () => void, active: boolean): void {
  const refetchRef = useRef(refetch)

  // Synced before paint so a tick never calls a stale callback (see
  // useRefetchOnReturn)
  useLayoutEffect(() => {
    refetchRef.current = refetch
  })

  useEffect(() => {
    if (!active) return
    const interval = setInterval(() => refetchRef.current(), LIVE_REFRESH_MS)
    return () => clearInterval(interval)
  }, [active])

  useRefetchOnReturn(refetch, active)
}
