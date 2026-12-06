"use client"

import { useEffect, useState } from "react"
import { isPastLockTime } from "@/lib/timezone"
import type { ShowStatus } from "@/lib/show-state"

// setTimeout fires immediately for delays over 2^31 - 1 ms (~24.8 days)
const MAX_TIMEOUT_MS = 2 ** 31 - 1

/**
 * A show's status: the server's answer, moving from open to locked when the
 * lock time passes while the page is open. Only the server knows when a show
 * goes live or final; pages that poll merge its answer with `laterStatus()`.
 */
export function useShowStatus(
  show: { status: ShowStatus; lockTime: string } | null
): ShowStatus {
  const lockTime = show?.lockTime
  const [passedLockTime, setPassedLockTime] = useState<string>()

  useEffect(() => {
    if (!lockTime) return

    let timer: ReturnType<typeof setTimeout>
    function wait(time: string): void {
      const delay = new Date(time).getTime() - Date.now()
      timer = setTimeout(
        () => {
          if (isPastLockTime(time)) setPassedLockTime(time)
          else wait(time)
        },
        Math.min(delay, MAX_TIMEOUT_MS)
      )
    }
    wait(lockTime)

    return () => clearTimeout(timer)
  }, [lockTime])

  if (!show) return "open"
  return show.status === "open" && passedLockTime === show.lockTime
    ? "locked"
    : show.status
}
