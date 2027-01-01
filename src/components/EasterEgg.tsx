"use client"

import { useEffect, useRef, useState } from "react"
import { X } from "lucide-react"
import { onHiddenGameOpen } from "@/lib/hidden-game"
import { StretchTheJamGame } from "./StretchTheJamGame"

// Two ways in: the classic Konami code on a keyboard, and whatever calls
// openHiddenGame() (tapping the hot dog on the leaderboard's podium).
const KONAMI_CODE = [
  "up",
  "up",
  "down",
  "down",
  "left",
  "right",
  "left",
  "right",
  "b",
  "a",
]

const KEY_TO_TOKEN: Record<string, string> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  b: "b",
  a: "a",
}

export function EasterEgg() {
  const [open, setOpen] = useState(false)
  const openRef = useRef(false)

  useEffect(() => {
    openRef.current = open
  }, [open])

  useEffect(() => onHiddenGameOpen(() => setOpen(true)), [])

  useEffect(() => {
    let progress = 0

    const processToken = (token: string) => {
      if (openRef.current) return
      if (token === KONAMI_CODE[progress]) {
        progress += 1
        if (progress === KONAMI_CODE.length) {
          setOpen(true)
          progress = 0
        }
      } else {
        progress = token === KONAMI_CODE[0] ? 1 : 0
      }
    }

    const isTypingTarget = (target: EventTarget | null) => {
      const el = target as HTMLElement | null
      return (
        !!el &&
        (el.tagName === "INPUT" ||
          el.tagName === "TEXTAREA" ||
          el.isContentEditable)
      )
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key
      const token = KEY_TO_TOKEN[key]
      if (token) processToken(token)
    }

    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [])

  useEffect(() => {
    if (!open) return
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false)
    }
    window.addEventListener("keydown", handleEscape)
    return () => window.removeEventListener("keydown", handleEscape)
  }, [open])

  return (
    <>
      {open && (
        <div className="fixed inset-0 bg-black/70 z-[200] flex items-center justify-center p-4">
          <div className="relative max-h-[90vh] w-full max-w-[408px]">
            <button
              onClick={() => setOpen(false)}
              className="absolute -top-3 -right-3 z-10 bg-[#c23a3a] hover:bg-[#d64545] text-white rounded-full p-1.5 shadow-lg transition-colors"
              aria-label="Close game"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="bg-[#2d4654] rounded-xl shadow-xl p-3 sm:p-6 max-h-[90vh] overflow-y-auto flex justify-center">
              <StretchTheJamGame />
            </div>
          </div>
        </div>
      )}
    </>
  )
}
