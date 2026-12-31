"use client"

import { useEffect } from "react"
import { usePathname } from "next/navigation"
import { useSession } from "next-auth/react"
import { startAnalytics, trackPixelPageView } from "@/lib/analytics"

/** Starts analytics once it's known who, if anyone, is signed in */
export function Analytics() {
  const { data: session, status } = useSession()
  const pathname = usePathname()
  const userId = session?.user?.id
  const impersonating = !!session?.impersonating

  useEffect(() => {
    if (status === "loading") return
    startAnalytics({ userId, impersonating })
  }, [status, userId, impersonating])

  // After the effect above, which says whether this is an impersonation
  const ready = status !== "loading"
  useEffect(() => {
    if (ready) trackPixelPageView()
  }, [ready, pathname])

  return null
}
