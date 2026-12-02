"use client"

import { useEffect, useState } from "react"
import { isPastLockTime } from "@/lib/timezone"

// setTimeout fires immediately for delays over 2^31 - 1 ms (~24.8 days)
const MAX_TIMEOUT_MS = 2 ** 31 - 1

/**
 * Whether a show is locked: the server's answer, switching to locked when the
 * lock time passes while the page is open.
 */
export function useShowLock(
  show: { isLocked: boolean; lockTime: string } | null
): boolean {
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

  return !!show && (show.isLocked || passedLockTime === show.lockTime)
}
