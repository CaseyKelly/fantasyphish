"use client"

import { useRef, useState, type CSSProperties, type ReactNode } from "react"
import { openHiddenGame } from "@/lib/hidden-game"

/** Quick taps on the hot dog that open the hidden game */
export const TAPS_TO_OPEN = 5
/** A tap later than this after the last one starts the count again */
const TAP_WINDOW_MS = 1800

/**
 * The way into the hidden game: tap the hot dog. Every tap shakes it harder
 * than the last, which is the only hint that more taps will do something.
 * Screen readers and the keyboard skip it; the Konami code is their way in.
 */
export function HotDogSecret({ children }: { children: ReactNode }) {
  const [taps, setTaps] = useState(0)
  const lastTapRef = useRef(0)

  const tap = () => {
    const now = Date.now()
    const count = now - lastTapRef.current > TAP_WINDOW_MS ? 1 : taps + 1
    lastTapRef.current = now

    if (count >= TAPS_TO_OPEN) {
      setTaps(0)
      openHiddenGame()
      return
    }
    setTaps(count)
    try {
      navigator.vibrate?.(10 * count)
    } catch {
      // Some browsers have vibrate and refuse it
    }
  }

  return (
    <button
      type="button"
      onClick={tap}
      tabIndex={-1}
      aria-hidden="true"
      className="block w-full cursor-default select-none [-webkit-tap-highlight-color:transparent]"
    >
      {/* A new key on each tap restarts the shake */}
      <span
        key={taps}
        className={taps > 0 ? "fp-hot-dog-shake block" : "block"}
        style={{ "--fp-hot-dog-shake": taps } as CSSProperties}
      >
        {children}
      </span>
    </button>
  )
}
