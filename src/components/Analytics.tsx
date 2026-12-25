"use client"

import { useEffect } from "react"
import { useSession } from "next-auth/react"
import { startAnalytics } from "@/lib/analytics"

/** Starts analytics once it's known who, if anyone, is signed in */
export function Analytics() {
  const { data: session, status } = useSession()
  const userId = session?.user?.id
  const impersonating = !!session?.impersonating

  useEffect(() => {
    if (status === "loading") return
    startAnalytics({ userId, impersonating })
  }, [status, userId, impersonating])

  return null
}
