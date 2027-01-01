"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useSession } from "next-auth/react"
import {
  FIELD_HEIGHT,
  FIELD_WIDTH,
  MARKER_RADIUS,
  MARKER_X,
  SONGS_PER_SET,
  createGroove,
  formatJamTime,
  grooveAt,
  grooveColor,
  jamLabel,
  jamMultiplier,
  bankedSeconds,
  pickSetlist,
  startSong,
  stepSong,
  type Groove,
  type Song,
} from "@/lib/jam-game"

const BEST_SCORE_KEY = "fantasyphish_jam_best"
/** How long after a jam ends before a press starts the next one. */
const NEXT_SONG_DELAY_MS = 500
const TRAIL_LENGTH = 14

type Phase = "intro" | "ready" | "jamming" | "gameover"

interface SongResult {
  name: string
  /** Jam seconds banked: all of a landed jam, part of a wrecked one. */
  seconds: number
  wrecked: boolean
}

interface LeaderboardEntry {
  username: string
  score: number
}

function buzz(ms: number) {
  if (!("vibrate" in navigator)) return
  try {
    navigator.vibrate(ms)
  } catch {
    // Not all browsers support vibrate; ignore.
  }
}

export function StretchTheJamGame() {
  const { data: session, status } = useSession()
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const phaseRef = useRef<Phase>("intro")
  const songRef = useRef<Song>(startSong())
  const grooveRef = useRef<Groove>({ phaseA: 0, phaseB: 0 })
  const holdingRef = useRef(false)
  const setlistRef = useRef<string[]>([])
  const resultsRef = useRef<SongResult[]>([])
  const readyAtRef = useRef(0)
  const nowRef = useRef(0)
  const lastTimeRef = useRef<number | null>(null)
  const trailRef = useRef<number[]>([])
  const sessionStatusRef = useRef(status)

  const [phase, setPhase] = useState<Phase>("intro")
  const [setlist, setSetlist] = useState<string[]>([])
  const [results, setResults] = useState<SongResult[]>([])
  const [jamSeconds, setJamSeconds] = useState(0)
  const [multiplier, setMultiplier] = useState(1)
  // The game only mounts once a player opens it, so never on the server
  const [best, setBest] = useState(
    () => Number(window.localStorage.getItem(BEST_SCORE_KEY)) || 0
  )
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([])
  const [justBeatBest, setJustBeatBest] = useState(false)
  const [achievementUnlocked, setAchievementUnlocked] = useState(false)

  useEffect(() => {
    sessionStatusRef.current = status
  }, [status])

  const refreshLeaderboard = async () => {
    try {
      const res = await fetch("/api/easter-egg/score")
      if (!res.ok) return
      const data = await res.json()
      setLeaderboard(Array.isArray(data.leaderboard) ? data.leaderboard : [])
      if (typeof data.yourBest === "number") {
        setBest((prev) => Math.max(prev, data.yourBest))
      }
    } catch {
      // The leaderboard is a nice-to-have; ignore network errors.
    }
  }

  useEffect(() => {
    async function load() {
      await refreshLeaderboard()
    }
    load()
  }, [])

  const changePhase = (next: Phase) => {
    phaseRef.current = next
    setPhase(next)
  }

  const cueSong = () => {
    songRef.current = startSong()
    grooveRef.current = createGroove()
    trailRef.current = []
    holdingRef.current = false
    readyAtRef.current = nowRef.current + NEXT_SONG_DELAY_MS
    setJamSeconds(0)
    setMultiplier(1)
  }

  const startSet = () => {
    setlistRef.current = pickSetlist()
    resultsRef.current = []
    setSetlist(setlistRef.current)
    setResults([])
    setJustBeatBest(false)
    setAchievementUnlocked(false)
    cueSong()
    // The Start button was just pressed, so the first jam can begin right away
    readyAtRef.current = 0
    changePhase("ready")
  }

  const finishSet = (finished: SongResult[]) => {
    changePhase("gameover")
    const total = finished.reduce((sum, song) => sum + song.seconds, 0)
    // Only a landed jam can be the longest; a wrecked one just adds to the set
    const longestJam = Math.max(
      0,
      ...finished.filter((song) => !song.wrecked).map((song) => song.seconds)
    )

    setBest((prevBest) => {
      if (total > prevBest) {
        window.localStorage.setItem(BEST_SCORE_KEY, String(total))
        return total
      }
      return prevBest
    })

    if (sessionStatusRef.current === "authenticated" && total > 0) {
      fetch("/api/easter-egg/score", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ score: total, longestJam }),
      })
        .then(async (res) => {
          if (!res.ok) return
          const data = await res.json()
          if (data.isNewBest) setJustBeatBest(true)
          if (data.achievementAwarded) setAchievementUnlocked(true)
          await refreshLeaderboard()
        })
        .catch(() => {})
    }
  }

  /** End the current jam. A landed one moves the set on; a trainwreck ends it. */
  const endSong = () => {
    const song = songRef.current
    const finished = [
      ...resultsRef.current,
      {
        name: setlistRef.current[resultsRef.current.length],
        seconds: bankedSeconds(song),
        wrecked: song.wrecked,
      },
    ]
    resultsRef.current = finished
    setResults(finished)
    buzz(song.wrecked ? 120 : 20)

    if (song.wrecked || finished.length >= SONGS_PER_SET) {
      finishSet(finished)
    } else {
      cueSong()
      changePhase("ready")
    }
  }

  const land = () => {
    if (phaseRef.current === "jamming") endSong()
  }

  const press = () => {
    if (phaseRef.current === "ready" && nowRef.current >= readyAtRef.current) {
      changePhase("jamming")
    }
    holdingRef.current = phaseRef.current === "jamming"
  }

  const release = () => {
    holdingRef.current = false
  }

  // The loop and the key handlers are set up once, so they reach the latest
  // handlers through refs
  const endSongRef = useRef(endSong)
  const pressRef = useRef(press)
  const landRef = useRef(land)
  useEffect(() => {
    endSongRef.current = endSong
    pressRef.current = press
    landRef.current = land
  })

  // Keyboard: hold Space or Up to lift, Enter to land
  useEffect(() => {
    const isLiftKey = (e: KeyboardEvent) => e.key === " " || e.key === "ArrowUp"
    const inSong = () =>
      phaseRef.current === "ready" || phaseRef.current === "jamming"

    const handleKeyDown = (e: KeyboardEvent) => {
      if (!inSong()) return
      if (isLiftKey(e)) {
        // Space would otherwise press whichever button has focus
        e.preventDefault()
        if (!e.repeat) pressRef.current()
      } else if (e.key === "Enter") {
        e.preventDefault()
        landRef.current()
      }
    }
    const handleKeyUp = (e: KeyboardEvent) => {
      if (!isLiftKey(e)) return
      if (inSong()) e.preventDefault()
      holdingRef.current = false
    }
    window.addEventListener("keydown", handleKeyDown)
    window.addEventListener("keyup", handleKeyUp)
    return () => {
      window.removeEventListener("keydown", handleKeyDown)
      window.removeEventListener("keyup", handleKeyUp)
    }
  }, [])

  const draw = useCallback((ctx: CanvasRenderingContext2D) => {
    const song = songRef.current
    const groove = grooveRef.current
    const [r, g, b] = grooveColor(song.elapsed)
    const jamming = phaseRef.current === "jamming"

    ctx.fillStyle = "#15242d"
    ctx.fillRect(0, 0, FIELD_WIDTH, FIELD_HEIGHT)

    // Stage lights: brighter the deeper the jam goes
    const glow = Math.min(0.05 + song.elapsed * 0.012, 0.3)
    for (let i = 0; i < 5; i++) {
      const x = (FIELD_WIDTH / 5) * (i + 0.5)
      const lean = Math.sin(song.distance * 0.004 + i * 1.3) * 40
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${i % 2 ? glow : glow * 0.6})`
      ctx.beginPath()
      ctx.moveTo(x - 6, 0)
      ctx.lineTo(x + 6, 0)
      ctx.lineTo(x + lean + 34, FIELD_HEIGHT)
      ctx.lineTo(x + lean - 34, FIELD_HEIGHT)
      ctx.closePath()
      ctx.fill()
    }

    // Beat lines scrolling past, so the speed is visible
    ctx.strokeStyle = "rgba(255, 255, 255, 0.06)"
    ctx.lineWidth = 1
    for (let x = -(song.distance % 90); x < FIELD_WIDTH; x += 90) {
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, FIELD_HEIGHT)
      ctx.stroke()
    }

    // The groove
    const step = 6
    ctx.beginPath()
    for (let x = 0; x <= FIELD_WIDTH; x += step) {
      const { center, half } = grooveAt(groove, song.distance + x)
      if (x === 0) ctx.moveTo(x, center - half)
      else ctx.lineTo(x, center - half)
    }
    for (let x = FIELD_WIDTH; x >= 0; x -= step) {
      const { center, half } = grooveAt(groove, song.distance + x)
      ctx.lineTo(x, center + half)
    }
    ctx.closePath()
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${song.inGroove ? 0.5 : 0.28})`
    ctx.fill()
    ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.95)`
    ctx.lineWidth = 2
    ctx.stroke()

    // Falling apart: the stage goes red
    if (song.wreck > 0) {
      ctx.fillStyle = `rgba(194, 58, 58, ${song.wreck * 0.4})`
      ctx.fillRect(0, 0, FIELD_WIDTH, FIELD_HEIGHT)
      ctx.fillStyle = "#d64545"
      ctx.fillRect(0, 0, FIELD_WIDTH * song.wreck, 5)
    }

    // The marker's trail
    if (jamming) {
      trailRef.current.forEach((y, i) => {
        const age = trailRef.current.length - i
        ctx.fillStyle = `rgba(244, 197, 66, ${0.3 * (1 - age / TRAIL_LENGTH)})`
        ctx.beginPath()
        ctx.arc(MARKER_X - age * 5, y, MARKER_RADIUS * 0.45, 0, Math.PI * 2)
        ctx.fill()
      })
    }

    // The marker: a donut
    ctx.save()
    ctx.shadowColor = "#f4c542"
    ctx.shadowBlur = song.inGroove && jamming ? 14 : 0
    ctx.strokeStyle = song.inGroove ? "#f4c542" : "#9aa7ad"
    ctx.lineWidth = MARKER_RADIUS * 0.75
    ctx.beginPath()
    ctx.arc(MARKER_X, song.y, MARKER_RADIUS * 0.7, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }, [])

  // Main loop
  useEffect(() => {
    const ctx = canvasRef.current?.getContext("2d")
    if (!ctx) return
    const canvas = ctx.canvas

    const dpr = Math.min(window.devicePixelRatio || 1, 3)
    canvas.width = FIELD_WIDTH * dpr
    canvas.height = FIELD_HEIGHT * dpr

    let raf = 0
    const tick = (time: number) => {
      nowRef.current = time
      const last = lastTimeRef.current ?? time
      const dt = Math.min((time - last) / 1000, 0.05)
      lastTimeRef.current = time

      if (phaseRef.current === "jamming") {
        const song = stepSong(
          songRef.current,
          grooveRef.current,
          holdingRef.current,
          dt
        )
        trailRef.current.push(song.y)
        if (trailRef.current.length > TRAIL_LENGTH) trailRef.current.shift()
        setJamSeconds(Math.floor(song.jamSeconds))
        setMultiplier(Math.round(jamMultiplier(song.elapsed) * 10) / 10)
        if (song.wrecked) endSongRef.current()
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      draw(ctx)
      raf = requestAnimationFrame(tick)
    }

    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [draw])

  const songNumber = Math.min(results.length + 1, SONGS_PER_SET)
  const songName = setlist[results.length]
  const lastResult = results[results.length - 1]
  const total = results.reduce((sum, song) => sum + song.seconds, 0)
  const inSong = phase === "ready" || phase === "jamming"

  return (
    <div className="flex w-full max-w-[360px] select-none flex-col gap-3">
      <div className="flex items-center justify-between px-1 text-sm text-gray-300">
        <span>
          {inSong ? (
            <>
              Song {songNumber} of {SONGS_PER_SET}:{" "}
              <span className="font-semibold text-white">{songName}</span>
            </>
          ) : (
            <span className="font-semibold text-white">Stretch the Jam</span>
          )}
        </span>
        <span>
          Best:{" "}
          <span className="font-semibold tabular-nums text-white">
            {formatJamTime(best)}
          </span>
        </span>
      </div>

      <div
        className="relative touch-none overflow-hidden rounded-lg border border-white/10"
        style={{ WebkitTouchCallout: "none" }}
        onPointerDown={(e) => {
          if (!inSong) return
          e.preventDefault()
          try {
            // Keeps the hold when the finger slides off the field
            e.currentTarget.setPointerCapture(e.pointerId)
          } catch {
            // The pointer is already gone; the hold still counts.
          }
          press()
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
        onContextMenu={(e) => e.preventDefault()}
      >
        <canvas
          ref={canvasRef}
          className="block w-full"
          style={{ aspectRatio: `${FIELD_WIDTH} / ${FIELD_HEIGHT}` }}
        />

        {inSong && (
          <div className="pointer-events-none absolute inset-x-0 top-3 flex flex-col items-center text-center">
            <span
              className="text-4xl font-bold tabular-nums text-white drop-shadow"
              aria-label="Jam time"
            >
              {formatJamTime(jamSeconds)}
            </span>
            {phase === "jamming" && (
              <span className="text-xs font-semibold text-[#f4c542]">
                {jamLabel(jamSeconds)} · {multiplier.toFixed(1)}x
              </span>
            )}
          </div>
        )}

        {phase === "ready" && (
          <div className="pointer-events-none absolute inset-x-0 bottom-6 flex flex-col items-center gap-1 px-6 text-center">
            {lastResult && (
              <p className="text-sm font-semibold text-[#f4c542]">
                Landed {lastResult.name} at {formatJamTime(lastResult.seconds)}
              </p>
            )}
            <p className="rounded-full bg-[#1e3340]/90 px-3 py-1 text-sm text-white">
              Press and hold to start {songName}
            </p>
          </div>
        )}

        {!inSong && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 overflow-y-auto bg-[#1e3340] px-5 py-4 text-center">
            {phase === "gameover" ? (
              <>
                {lastResult.wrecked ? (
                  <p className="text-lg font-bold text-[#ff8a8a]">
                    Trainwreck! {lastResult.name} fell apart
                  </p>
                ) : (
                  <p className="text-lg font-bold text-white">Set break!</p>
                )}
                <ol className="w-full max-w-[250px] space-y-0.5 text-left text-sm">
                  {results.map((song, i) => (
                    <li
                      key={`${song.name}-${i}`}
                      className="flex justify-between gap-3 text-gray-200"
                    >
                      <span className="truncate">{song.name}</span>
                      <span
                        className={`tabular-nums ${
                          song.wrecked ? "text-[#ff8a8a]" : "text-white"
                        }`}
                      >
                        {song.wrecked
                          ? `Trainwreck · ${formatJamTime(song.seconds)}`
                          : formatJamTime(song.seconds)}
                      </span>
                    </li>
                  ))}
                  <li className="flex justify-between gap-3 border-t border-white/15 pt-1 font-semibold text-[#f4c542]">
                    <span>Total</span>
                    <span className="tabular-nums">{formatJamTime(total)}</span>
                  </li>
                </ol>
                {justBeatBest && (
                  <p className="text-sm font-semibold text-[#f4c542]">
                    🎉 New personal best!
                  </p>
                )}
                {achievementUnlocked && (
                  <p className="text-sm font-semibold text-[#f4c542]">
                    🏆 Achievement unlocked: Type II!
                  </p>
                )}
              </>
            ) : (
              <>
                <p className="text-lg font-bold text-white">Stretch the Jam</p>
                <p className="max-w-[260px] text-sm text-gray-300">
                  Hold to rise, let go to fall. Stay in the groove and the jam
                  gets longer. Land it to keep the time and play the next song.
                  A trainwreck ends your set and keeps only half that jam.
                </p>
                <p className="text-xs text-gray-400">
                  Up to five songs. Longest set wins.
                </p>
              </>
            )}
            <button
              onClick={startSet}
              className="rounded-lg bg-[#c23a3a] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#d64545]"
            >
              {phase === "gameover" ? "Play Again" : "Start"}
            </button>
          </div>
        )}
      </div>

      {inSong ? (
        <button
          // Pointer down, not click: landing can't wait for the finger to lift
          onPointerDown={land}
          onClick={land}
          disabled={phase !== "jamming"}
          className="rounded-lg bg-[#f4c542] py-4 text-base font-bold text-[#1e3340] transition-colors active:bg-[#ffd95e] disabled:bg-white/10 disabled:text-gray-400"
        >
          {phase === "jamming"
            ? `Land it · ${formatJamTime(jamSeconds)}`
            : `Set so far · ${formatJamTime(total)}`}
        </button>
      ) : (
        <div className="rounded-lg border border-white/10 bg-[#1e3340] p-3">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">
              🏆 Longest Sets
            </h3>
            {status === "unauthenticated" && (
              <span className="text-xs text-gray-400">
                Log in to save your set
              </span>
            )}
          </div>
          {leaderboard.length === 0 ? (
            <p className="text-xs text-gray-400">No sets yet. Be the first!</p>
          ) : (
            <ol className="max-h-32 space-y-1 overflow-y-auto text-sm">
              {leaderboard.map((entry, i) => (
                <li
                  key={`${entry.username}-${i}`}
                  className={`flex items-center justify-between rounded px-2 py-1 ${
                    session?.user?.username === entry.username
                      ? "bg-[#c23a3a]/20 text-white"
                      : "text-gray-300"
                  }`}
                >
                  <span>
                    <span className="mr-2 text-slate-400">{i + 1}.</span>
                    {entry.username}
                  </span>
                  <span className="font-semibold tabular-nums">
                    {formatJamTime(entry.score)}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  )
}
