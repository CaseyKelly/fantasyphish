"use client"

import { useEffect, useState } from "react"

/** "47:12", or "1:05:09" with an hour or more to go. */
function formatTimeLeft(ms: number): string {
  const total = Math.ceil(ms / 1000)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = String(total % 60).padStart(2, "0")
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`
}

/** New Year's Eve's heading: the time left until midnight at the show. */
export function NewYearCountdown({ newYear }: { newYear: Date }) {
  // Null until the browser takes over, since the server's clock would not
  // match the browser's
  const [now, setNow] = useState<number | null>(null)

  useEffect(() => {
    const tick = () => setNow(Date.now())
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [])

  const msLeft = now === null ? null : newYear.getTime() - now

  return (
    <div className="relative flex min-h-[4.5rem] items-center justify-between gap-4 bg-[#233d4d] px-4 py-3 sm:px-6">
      <h2 className="font-display font-bold text-xl text-white">
        New Year&apos;s Eve
      </h2>
      {msLeft !== null &&
        (msLeft > 0 ? (
          <div className="text-right">
            <div
              role="timer"
              className="font-display font-bold text-2xl leading-tight text-white tabular-nums"
            >
              {formatTimeLeft(msLeft)}
            </div>
            <div className="text-sm text-slate-300">to midnight</div>
          </div>
        ) : (
          <p className="font-display font-bold text-xl text-yellow-300">
            Happy New Year!
          </p>
        ))}
    </div>
  )
}
