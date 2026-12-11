"use client"

import { useState, useMemo, useEffect, useRef } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { toast } from "sonner"
import {
  Search,
  X,
  Music,
  Star,
  ChevronDown,
  ChevronUp,
  Lock,
  Check,
  MapPin,
  Calendar,
  AlertCircle,
  CheckCircle,
  Trophy,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { ShowStatusHeading } from "@/components/ShowStatusHeading"
import { useShowStatus } from "@/hooks/useShowStatus"
import type { ClientShow } from "@/lib/client-show"
import { laterStatus, type ShowStatus } from "@/lib/show-state"
import {
  getTimezoneAbbr,
  parseUTCDate,
  formatTimeOfDay,
} from "@/lib/date-utils"
import { useFocusTrap } from "@/hooks/useFocusTrap"
import { readPickDraft, writePickDraft, clearPickDraft } from "@/lib/pickDraft"
import {
  describePickUpdateNeeded,
  getOpenerLabel,
  getOpenerSet,
  getOpenerSets,
  getPickUpdateNeeded,
  getRegularPickCount,
  POINTS,
  TOTAL_PICKS,
} from "@/lib/pick-rules"

interface Song {
  id: string
  name: string
  slug: string
  artist: string
  timesPlayed: number
  gap: number | null
  lastPlayed: Date | null
}

interface Pick {
  songId: string
  songName: string
  pickType: "OPENER" | "ENCORE" | "REGULAR"
  openerSet?: number | null
  wasPlayed?: boolean | null
  pointsEarned?: number | null
}

// One picker section per opener set, plus the encore and regular sections
type Slot = `opener-${number}` | "encore" | "regular"

function openerSlot(set: number): Slot {
  return `opener-${set}`
}

function slotOpenerSet(slot: Slot): number | null {
  return slot.startsWith("opener-")
    ? Number(slot.slice("opener-".length))
    : null
}

function buildOpenerPicks(
  setCount: number,
  picks: Pick[] | undefined
): (Pick | null)[] {
  return getOpenerSets(setCount).map(
    (set) =>
      picks?.find((p) => p.pickType === "OPENER" && getOpenerSet(p) === set) ??
      null
  )
}

interface SongPickerProps {
  show: ClientShow
  songs: Song[]
  existingPicks?: Pick[]
  totalPoints?: number | null
  guestMode?: boolean
  onGuestSubmit?: (picks: Pick[]) => void
  onSubmitSuccess?: () => void
  userId?: string
}

export function SongPicker({
  show,
  songs,
  existingPicks,
  totalPoints,
  guestMode = false,
  onGuestSubmit,
  onSubmitSuccess,
  userId,
}: SongPickerProps) {
  const router = useRouter()
  const setCount = show.setCount
  const regularCount = getRegularPickCount(setCount)
  const [searchQuery, setSearchQuery] = useState("")
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [expandedSection, setExpandedSection] = useState<Slot | null>(
    openerSlot(1)
  )
  const [isMobile, setIsMobile] = useState(false)
  const [mobileModalOpen, setMobileModalOpen] = useState<Slot | null>(null)
  const [justSaved, setJustSaved] = useState(false)
  const mobileModalRef = useRef<HTMLDivElement>(null)
  // Live scoring state for the locked panel, refreshed periodically once
  // picks are locked. Until the first refresh the panel shows existingPicks,
  // which can still change if picks are saved while this page is open.
  const [livePicks, setLivePicks] = useState<Pick[]>()
  // The status from the last refresh, so the header goes live, then final,
  // without a reload. It never moves the show back (`laterStatus()`).
  const [polledStatus, setPolledStatus] = useState<ShowStatus>("open")
  const status = laterStatus(useShowStatus(show), polledStatus)
  const isLocked = status !== "open"
  const isFinal = status === "final"
  const activeModalSlot = isLocked ? null : mobileModalOpen
  const [liveTotalPoints, setLiveTotalPoints] = useState<
    number | null | undefined
  >(totalPoints)

  // Refresh live scoring for the locked panel. Data only changes as often as
  // the /api/score cron runs (every 10 minutes), so there's no benefit to
  // polling more often - and this endpoint reads from Postgres, not
  // phish.net, so it carries no phish.net rate-limit risk either way.
  useEffect(() => {
    if (
      !isLocked ||
      guestMode ||
      !existingPicks ||
      existingPicks.length === 0 ||
      isFinal
    ) {
      return
    }

    const interval = setInterval(
      async () => {
        try {
          const res = await fetch(`/api/results/${show.id}`)
          if (!res.ok) return
          const data = await res.json()

          const scoredByKey = new Map<
            string,
            { wasPlayed: boolean | null; pointsEarned: number | null }
          >()
          for (const p of data.submission.picks as Array<{
            song: string
            pickType: string
            wasPlayed: boolean | null
            pointsEarned: number | null
          }>) {
            scoredByKey.set(`${p.pickType}:${p.song.toLowerCase().trim()}`, {
              wasPlayed: p.wasPlayed,
              pointsEarned: p.pointsEarned,
            })
          }

          setLivePicks(
            existingPicks.map((pick) => {
              const scored = scoredByKey.get(
                `${pick.pickType}:${pick.songName.toLowerCase().trim()}`
              )
              return scored ? { ...pick, ...scored } : pick
            })
          )
          setLiveTotalPoints(data.submission.totalPoints)
          setPolledStatus(data.show.status)
        } catch (err) {
          console.error("Error refreshing live scoring:", err)
        }
      },
      10 * 60 * 1000
    )

    return () => clearInterval(interval)
  }, [isLocked, guestMode, existingPicks, isFinal, show.id])

  // Detect mobile viewport
  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 640)
    }
    checkMobile()
    window.addEventListener("resize", checkMobile)
    return () => window.removeEventListener("resize", checkMobile)
  }, [])

  // Initialize picks from existing submission
  const [openerPicks, setOpenerPicks] = useState<(Pick | null)[]>(() =>
    buildOpenerPicks(setCount, existingPicks)
  )
  const [encorePick, setEncorePick] = useState<Pick | null>(
    existingPicks?.find((p) => p.pickType === "ENCORE") || null
  )
  const [regularPicks, setRegularPicks] = useState<Pick[]>(
    existingPicks?.filter((p) => p.pickType === "REGULAR") || []
  )

  // Track if the current on-screen picks differ from what's saved on the
  // server - true both for edits to an already-submitted set, and for a
  // first-time selection that's never been submitted at all.
  const hasUnsavedChanges = useMemo(() => {
    const existingOpeners = buildOpenerPicks(setCount, existingPicks)
    const existingEncore = existingPicks?.find((p) => p.pickType === "ENCORE")
    const existingRegular =
      existingPicks?.filter((p) => p.pickType === "REGULAR") ?? []

    if (openerPicks.some((p, i) => p?.songId !== existingOpeners[i]?.songId)) {
      return true
    }
    if (encorePick?.songId !== existingEncore?.songId) return true
    if (regularPicks.length !== existingRegular.length) return true

    const regularSongIds = new Set(regularPicks.map((p) => p.songId))
    const existingRegularIds = new Set(existingRegular.map((p) => p.songId))

    for (const id of regularSongIds) {
      if (!existingRegularIds.has(id)) return true
    }

    return false
  }, [openerPicks, encorePick, regularPicks, existingPicks, setCount])

  const restoredDraftKeyRef = useRef<string | null>(null)
  const [draftHydrated, setDraftHydrated] = useState(false)

  // Restore an unsaved draft from localStorage once per (userId, show) pair.
  // This runs post-mount rather than in the useState initializers above
  // because those also run during SSR (no `window`) - reading localStorage
  // there would make the client's first hydration render disagree with the
  // server-rendered markup. Doing it here means one extra render right
  // after mount (a brief flash to the restored picks), which is an
  // acceptable tradeoff for avoiding hydration mismatches.
  useEffect(() => {
    const restoreDraft = () => {
      if (guestMode || isLocked || !userId) return
      // Wait for the song catalog to actually load before restoring - an
      // empty `songs` list (e.g. a transient fetch failure on the client
      // picks page, which starts `songs` at []) would make every stored
      // pick look invalid and mark the draft hydrated with nothing
      // restored, letting the persist effect below wipe a real draft.
      if (songs.length === 0) return

      const key = `${userId}:${show.id}`
      if (restoredDraftKeyRef.current === key) return
      restoredDraftKeyRef.current = key

      const validSongIds = new Set(songs.map((s) => s.id))
      const draft = readPickDraft(userId, show.id, validSongIds, setCount)

      if (draft) {
        const draftRegularIds = new Set(draft.regularPicks.map((p) => p.songId))
        const currentRegularIds = new Set(regularPicks.map((p) => p.songId))
        const changed =
          draft.openerPicks.some(
            (p, i) => (p?.songId ?? null) !== (openerPicks[i]?.songId ?? null)
          ) ||
          (draft.encorePick?.songId ?? null) !== (encorePick?.songId ?? null) ||
          draftRegularIds.size !== currentRegularIds.size ||
          [...draftRegularIds].some((id) => !currentRegularIds.has(id))

        if (changed) {
          setOpenerPicks(draft.openerPicks)
          setEncorePick(draft.encorePick)
          setRegularPicks(draft.regularPicks)
          toast.info("Restored your unsaved picks from last time")
        }
      }

      setDraftHydrated(true)
    }

    restoreDraft()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, show.id, guestMode, isLocked, songs.length])

  // Persist every pick change once the initial restore pass has run.
  // Gated on `draftHydrated` so this effect doesn't overwrite the
  // just-restored draft with the stale pre-restore values on mount.
  // A draft is only ever unsaved changes: once the picks on screen match
  // the saved ones (such as the /picks page a save redirects to) it's
  // dropped, so a later visit never restores picks that were already
  // saved, or that have since been replaced from another device.
  useEffect(() => {
    if (guestMode || isLocked || !userId || !draftHydrated) return
    if (!hasUnsavedChanges) {
      clearPickDraft(userId, show.id)
      return
    }
    writePickDraft(userId, show.id, { openerPicks, encorePick, regularPicks })
  }, [
    userId,
    show.id,
    guestMode,
    isLocked,
    draftHydrated,
    hasUnsavedChanges,
    openerPicks,
    encorePick,
    regularPicks,
  ])

  // Auto-clear justSaved state after a delay to avoid showing both icons
  useEffect(() => {
    if (justSaved) {
      const timer = setTimeout(() => setJustSaved(false), 3000)
      return () => clearTimeout(timer)
    }
  }, [justSaved])

  // Prevent background scroll when mobile modal is open
  useEffect(() => {
    document.body.style.overflow = activeModalSlot ? "hidden" : ""

    return () => {
      document.body.style.overflow = ""
    }
  }, [activeModalSlot])

  // Close the mobile modal and clear its search field together, so the
  // search box always starts empty next time the modal opens.
  const closeMobileModal = () => {
    setMobileModalOpen(null)
    setSearchQuery("")
  }

  useFocusTrap(mobileModalRef, activeModalSlot !== null, closeMobileModal)

  // Filter songs based on search
  const filteredSongs = useMemo(() => {
    if (!searchQuery) return songs
    const query = searchQuery.toLowerCase()
    return songs.filter(
      (song) =>
        song.name.toLowerCase().includes(query) ||
        song.artist.toLowerCase().includes(query)
    )
  }, [songs, searchQuery])

  // Get all selected song IDs
  const selectedSongIds = useMemo(() => {
    const ids = new Set<string>()
    openerPicks.forEach((p) => p && ids.add(p.songId))
    if (encorePick) ids.add(encorePick.songId)
    regularPicks.forEach((p) => ids.add(p.songId))
    return ids
  }, [openerPicks, encorePick, regularPicks])

  const handleSelectSong = (song: Song, slot: Slot) => {
    if (isLocked) return

    // Clear "just saved" state when making changes
    if (justSaved) setJustSaved(false)

    const openerSet = slotOpenerSet(slot)

    if (openerSet !== null) {
      const pick: Pick = {
        songId: song.id,
        songName: song.name,
        pickType: "OPENER",
        openerSet,
      }
      setOpenerPicks(
        openerPicks.map((p, i) => (i === openerSet - 1 ? pick : p))
      )
      if (isMobile) {
        closeMobileModal()
      } else {
        setExpandedSection(
          openerSet < setCount ? openerSlot(openerSet + 1) : "encore"
        )
      }
      return
    }

    const pickType = slot === "encore" ? "ENCORE" : "REGULAR"
    const pick: Pick = {
      songId: song.id,
      songName: song.name,
      pickType,
    }

    if (pickType === "ENCORE") {
      setEncorePick(pick)
      if (isMobile) {
        closeMobileModal()
      } else {
        setExpandedSection("regular")
      }
    } else {
      if (regularPicks.length < regularCount) {
        setRegularPicks([...regularPicks, pick])
        if (regularPicks.length === regularCount - 1) {
          if (isMobile) {
            closeMobileModal()
          } else {
            setExpandedSection(null)
          }
        }
      }
    }
  }

  const handleRemovePick = (slot: Slot, songId?: string) => {
    if (isLocked) return

    // Clear "just saved" state when making changes
    if (justSaved) setJustSaved(false)

    const openerSet = slotOpenerSet(slot)
    if (openerSet !== null) {
      setOpenerPicks(
        openerPicks.map((p, i) => (i === openerSet - 1 ? null : p))
      )
    } else if (slot === "encore") {
      setEncorePick(null)
    } else if (songId) {
      setRegularPicks(regularPicks.filter((p) => p.songId !== songId))
    }
  }

  const handleSubmit = async () => {
    const chosenOpeners = openerPicks.filter((p): p is Pick => p !== null)
    if (
      chosenOpeners.length !== setCount ||
      !encorePick ||
      regularPicks.length !== regularCount
    ) {
      toast.error("Please complete all picks before submitting")
      return
    }

    // If in guest mode, call the onGuestSubmit callback
    if (guestMode && onGuestSubmit) {
      const allPicks = [...chosenOpeners, encorePick, ...regularPicks]
      onGuestSubmit(allPicks)
      return
    }

    setIsSubmitting(true)

    try {
      const picks = [
        ...chosenOpeners.map((p) => ({
          songId: p.songId,
          pickType: "OPENER",
          openerSet: p.openerSet,
        })),
        { songId: encorePick.songId, pickType: "ENCORE" },
        ...regularPicks.map((p) => ({ songId: p.songId, pickType: "REGULAR" })),
      ]

      const response = await fetch("/api/picks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ showId: show.id, picks }),
      })

      const data = await response.json()

      if (!response.ok) {
        toast.error(data.error || "Failed to submit picks")
      } else {
        // Set justSaved state to show success feedback
        setJustSaved(true)
        if (userId) clearPickDraft(userId, show.id)

        toast.success(data.message || "Picks submitted successfully!")

        // If onSubmitSuccess callback is provided, call it instead of redirecting
        if (onSubmitSuccess) {
          onSubmitSuccess()
        } else {
          router.push("/picks")
          router.refresh()
        }
      }
    } catch {
      toast.error("An unexpected error occurred")
    } finally {
      setIsSubmitting(false)
    }
  }

  const isComplete =
    openerPicks.every((p) => p !== null) &&
    !!encorePick &&
    regularPicks.length === regularCount

  // Saved picks made before an admin raised the show's set count. They keep
  // scoring as they are, but need the new set openers (and room made for
  // them among the regular picks) before they can be saved again.
  const savedPicksNeedUpdate =
    !isLocked &&
    !!existingPicks &&
    existingPicks.length > 0 &&
    getPickUpdateNeeded(existingPicks, setCount) !== null
  const currentUpdateNeeded = getPickUpdateNeeded(
    [
      ...openerPicks.filter((p): p is Pick => p !== null),
      ...(encorePick ? [encorePick] : []),
      ...regularPicks,
    ],
    setCount
  )
  const extraRegularPicks = currentUpdateNeeded?.extraRegularPicks ?? 0
  const remainingText =
    extraRegularPicks > 0 && currentUpdateNeeded
      ? describePickUpdateNeeded(currentUpdateNeeded)
      : `${TOTAL_PICKS - selectedSongIds.size} ${
          TOTAL_PICKS - selectedSongIds.size === 1 ? "pick" : "picks"
        } remaining`

  const getOpenerTitle = (set: number) => getOpenerLabel(set, setCount)

  const renderSongList = (slot: Slot) => (
    <div className="max-h-64 overflow-y-auto space-y-1 p-1">
      {filteredSongs.length === 0 ? (
        <p className="text-center text-gray-400 py-4">No songs found</p>
      ) : (
        filteredSongs.map((song) => {
          const isSelected = selectedSongIds.has(song.id)
          const isDisabled = isSelected || isLocked

          return (
            <button
              key={song.id}
              onClick={() => !isDisabled && handleSelectSong(song, slot)}
              disabled={isDisabled}
              aria-pressed={isSelected}
              className={`w-full text-left px-3 py-2 rounded-lg transition-all ${
                isSelected
                  ? "bg-[#1e3340]/60 text-gray-500 cursor-not-allowed"
                  : "hover:bg-[#4a6b7d]/50 focus:bg-[#4a6b7d]/50 focus:outline-none focus:ring-2 focus:ring-[#c23a3a]/50 text-white"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium flex-1 min-w-0 truncate">
                  {song.name}
                </p>
                <div className="flex items-center gap-2 flex-shrink-0">
                  {song.gap !== null &&
                    song.gap !== undefined &&
                    (() => {
                      const showsAgo = song.gap + 1
                      return (
                        <span className="text-xs text-gray-400 whitespace-nowrap">
                          played {showsAgo} {showsAgo === 1 ? "show" : "shows"}{" "}
                          ago
                        </span>
                      )
                    })()}
                  {isSelected && (
                    <Check
                      aria-hidden="true"
                      className="h-4 w-4 text-green-500"
                    />
                  )}
                </div>
              </div>
            </button>
          )
        })
      )}
    </div>
  )

  const renderMobileModal = () => {
    if (!activeModalSlot) return null

    const slot = activeModalSlot
    const openerSet = slotOpenerSet(slot)
    const isRegular = slot === "regular"
    let title = ""
    let currentPick = null
    let picks: Pick[] = []

    if (openerSet !== null) {
      title = `Select ${getOpenerTitle(openerSet)}`
      currentPick = openerPicks[openerSet - 1]
    } else if (slot === "encore") {
      title = "Select Encore"
      currentPick = encorePick
    } else {
      title = "Select Regular Picks"
      picks = regularPicks
    }

    return (
      <div
        className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
        style={{ minHeight: "100dvh" }}
      >
        <div
          ref={mobileModalRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="mobile-picker-modal-title"
          className="bg-[#233d4d] w-full max-w-2xl rounded-lg max-h-[90dvh] flex flex-col border-2 border-[#4a6b7d]/60"
        >
          {/* Modal Header */}
          <div className="flex items-center justify-between p-4 border-b-2 border-[#4a6b7d]/60">
            <h2
              id="mobile-picker-modal-title"
              className="text-xl font-semibold text-white"
            >
              {title}
            </h2>
            <button
              onClick={closeMobileModal}
              aria-label="Close"
              className="p-2 hover:bg-[#4a6b7d]/50 rounded-lg transition-colors"
            >
              <X aria-hidden="true" className="h-5 w-5 text-gray-400" />
            </button>
          </div>

          {/* Current Selection */}
          {!isRegular && currentPick && (
            <div className="p-4 border-b-2 border-[#4a6b7d]/60">
              <button
                onClick={() => handleRemovePick(slot)}
                className="w-full flex items-center justify-between px-4 py-3 bg-[#4a6b7d] rounded-lg text-white hover:bg-[#5a7b8d] transition-colors"
              >
                <span>Current: {currentPick.songName}</span>
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>
          )}

          {isRegular && picks.length > 0 && (
            <div className="p-4 border-b-2 border-[#4a6b7d]/60">
              <p className="text-sm text-gray-400 mb-2">
                Selected ({picks.length}/{regularCount}):
              </p>
              <div className="flex flex-wrap gap-2">
                {picks.map((pick) => (
                  <button
                    key={pick.songId}
                    onClick={() => handleRemovePick("regular", pick.songId)}
                    aria-label={`Remove ${pick.songName}`}
                    className="flex items-center space-x-1 px-3 py-1.5 bg-[#4a6b7d] rounded-full text-sm text-white hover:bg-[#5a7b8d] transition-colors"
                  >
                    <span>{pick.songName}</span>
                    <X aria-hidden="true" className="h-3 w-3" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Search */}
          <div className="p-4 border-b-2 border-[#4a6b7d]/60">
            <div className="relative">
              <Search
                aria-hidden="true"
                className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400"
              />
              <Input
                type="text"
                aria-label="Search songs"
                placeholder="Search songs..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear search"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white"
                >
                  <X aria-hidden="true" className="h-5 w-5" />
                </button>
              )}
            </div>
          </div>

          {/* Song List */}
          <div className="flex-1 overflow-y-auto px-4 pt-4 pb-4">
            {isRegular && picks.length > regularCount ? (
              <p className="text-center text-yellow-400 py-4">
                Remove {picks.length - regularCount} regular{" "}
                {picks.length - regularCount === 1 ? "pick" : "picks"} above to
                make room
              </p>
            ) : isRegular && picks.length === regularCount ? (
              <p className="text-center text-green-400 py-4">
                All {regularCount} regular picks selected!
              </p>
            ) : (
              renderSongList(slot)
            )}
          </div>
        </div>
      </div>
    )
  }

  const renderLockedPanel = () => {
    const picks = livePicks ?? existingPicks

    if (!picks || picks.length === 0) {
      return (
        <Card className="max-w-md mx-4 sm:mx-0 text-center shadow-2xl">
          <CardContent>
            <div className="mb-6 flex justify-center">
              <div className="relative">
                <div className="absolute inset-0 bg-[#c23a3a]/30 blur-3xl rounded-full animate-pulse" />
                <div className="relative bg-gradient-to-br from-[#c23a3a] to-[#d64545] p-6 rounded-full">
                  <Music aria-hidden="true" className="h-16 w-16 text-white" />
                </div>
              </div>
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-white mb-4">
              {isFinal ? "That One's In The Books" : "Picks Are Closed"}
            </h2>
            <p className="text-gray-400 mb-6">
              {isFinal
                ? "This show has wrapped up. Check the results, then make sure you're picked in before the next one!"
                : status === "live"
                  ? "This show has started, so picks are closed for everyone. Check back after the show for results, and don't miss your chance to pick next time!"
                  : "Picks are closed for everyone. Check back after the show for results, and don't miss your chance to pick next time!"}
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
              {guestMode && (
                <Link
                  href="/register"
                  className="inline-flex items-center gap-2 px-4 py-2 bg-[#c23a3a] hover:bg-[#d64545] text-white font-semibold rounded-lg shadow-lg shadow-[#c23a3a]/20 transition-colors"
                >
                  Sign Up To Play
                </Link>
              )}
              <Link
                href="/leaderboard"
                className={
                  guestMode
                    ? "inline-flex items-center gap-2 px-4 py-2 bg-[#3d5a6c]/50 hover:bg-[#3d5a6c]/70 text-white font-semibold rounded-lg border border-[#3d5a6c]/70 transition-colors"
                    : "inline-flex items-center gap-2 px-4 py-2 bg-[#c23a3a] hover:bg-[#d64545] text-white font-semibold rounded-lg shadow-lg shadow-[#c23a3a]/20 transition-colors"
                }
              >
                <Trophy aria-hidden="true" className="h-4 w-4" />
                View Leaderboard
              </Link>
            </div>
          </CardContent>
        </Card>
      )
    }

    const openers = buildOpenerPicks(setCount, picks)
    const encore = picks.find((p) => p.pickType === "ENCORE")
    const regulars = picks.filter((p) => p.pickType === "REGULAR")
    const hasScoringStarted = picks.some(
      (p) => p.wasPlayed !== null && p.wasPlayed !== undefined
    )

    const specialPickClasses = (pick?: Pick) => {
      if (!pick || pick.wasPlayed === null || pick.wasPlayed === undefined) {
        return "bg-[#3d5a6c]/30 border border-[#3d5a6c]/50"
      }
      return pick.wasPlayed
        ? "bg-green-500/10 border border-green-500/30"
        : "bg-red-500/10 border border-red-500/30"
    }

    const regularPickClasses = (pick: Pick) => {
      if (pick.wasPlayed === null || pick.wasPlayed === undefined) {
        return "bg-[#4a6b7d]/40 text-gray-200"
      }
      return pick.wasPlayed
        ? "bg-green-500/20 text-green-400"
        : "bg-slate-700 text-slate-400"
    }

    const renderSpecialPick = (label: string, pick: Pick) => (
      <div
        className={`flex items-center gap-2 px-3 py-2 rounded-lg ${specialPickClasses(pick)}`}
      >
        <Star
          aria-hidden="true"
          className="h-4 w-4 text-[#c23a3a] flex-shrink-0"
        />
        <span className="text-xs text-gray-400 flex-shrink-0">{label}</span>
        <span className="text-sm text-white truncate flex-1 text-left">
          {pick.songName}
        </span>
        {pick.wasPlayed !== null && pick.wasPlayed !== undefined && (
          <span
            className={`text-xs font-semibold flex-shrink-0 ${
              pick.wasPlayed ? "text-green-400" : "text-red-400"
            }`}
          >
            {pick.wasPlayed ? `+${pick.pointsEarned ?? 0}` : "0"}
          </span>
        )}
      </div>
    )

    return (
      <Card className="max-w-md mx-4 sm:mx-0 text-center shadow-2xl">
        <CardContent>
          <div className="mb-6 flex justify-center">
            <div className="relative">
              <div className="absolute inset-0 bg-[#c23a3a]/30 blur-3xl rounded-full animate-pulse" />
              <div className="relative bg-gradient-to-br from-[#c23a3a] to-[#d64545] p-6 rounded-full">
                <Lock aria-hidden="true" className="h-16 w-16 text-white" />
              </div>
            </div>
          </div>
          <h2 className="text-2xl sm:text-3xl font-bold text-white mb-4">
            Your Picks Are Locked In
          </h2>
          <p className="text-gray-400 mb-6">
            {isFinal
              ? "The show is over — here's how you did!"
              : status === "live"
                ? "The show has started and picks can no longer be changed. Scores update live as songs are played."
                : "Picks can no longer be changed. Scores update live once the show starts."}
          </p>

          <div className="text-left mb-6 space-y-2">
            {openers.map(
              (opener, i) =>
                opener && (
                  <div key={opener.songId}>
                    {renderSpecialPick(getOpenerTitle(i + 1), opener)}
                  </div>
                )
            )}
            {encore && renderSpecialPick("Encore", encore)}
            {regulars.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {regulars.map((pick) => (
                  <span
                    key={pick.songId}
                    className={`px-3 py-1 rounded-full text-xs flex items-center gap-1 ${regularPickClasses(pick)}`}
                  >
                    <span>{pick.songName}</span>
                    {pick.wasPlayed !== null &&
                      pick.wasPlayed !== undefined &&
                      (pick.wasPlayed ? (
                        <Check aria-hidden="true" className="h-3 w-3" />
                      ) : (
                        <X aria-hidden="true" className="h-3 w-3" />
                      ))}
                  </span>
                ))}
              </div>
            )}
          </div>

          {hasScoringStarted ? (
            <div className="inline-flex items-center space-x-2 px-6 py-3 bg-[#3d5a6c]/50 rounded-xl border border-[#3d5a6c]/70 mb-6">
              <span className="text-gray-300 font-medium">
                {isFinal ? "Final score:" : "Score so far:"}
              </span>
              <span className="text-white font-bold text-lg">
                {liveTotalPoints ?? 0} pts
              </span>
            </div>
          ) : (
            <div className="inline-flex items-center space-x-3 px-6 py-3 bg-[#3d5a6c]/50 rounded-xl border border-[#3d5a6c]/70 mb-6">
              <CheckCircle
                aria-hidden="true"
                className="h-5 w-5 text-green-400"
              />
              <span className="text-gray-300 font-medium">
                Your picks are saved
              </span>
            </div>
          )}

          <div>
            <Link
              href="/leaderboard"
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#c23a3a] hover:bg-[#d64545] text-white font-semibold rounded-lg shadow-lg shadow-[#c23a3a]/20 transition-colors"
            >
              <Trophy className="h-4 w-4" />
              View Leaderboard
            </Link>
          </div>
        </CardContent>
      </Card>
    )
  }

  const renderPickCard = (
    slot: Slot,
    title: string,
    subtitle: string,
    icon: React.ReactNode,
    currentPick: Pick | null,
    pickCount?: number
  ) => {
    const isExpanded = expandedSection === slot
    const isRegular = slot === "regular"

    const panelId = `picker-panel-${slot}`

    return (
      <Card className="overflow-hidden" blur={false}>
        {/* The button carries the padding; the divider only separates an open panel */}
        <CardHeader
          className={`p-0 sm:p-0 ${!isMobile && isExpanded ? "" : "border-b-0"}`}
        >
          <button
            type="button"
            className="w-full text-left px-4 py-3 sm:px-6 cursor-pointer"
            aria-expanded={isMobile ? undefined : isExpanded}
            aria-haspopup={isMobile && !isLocked ? "dialog" : undefined}
            aria-controls={!isMobile ? panelId : undefined}
            onClick={() => {
              if (isMobile && !isLocked) {
                setMobileModalOpen(slot)
              } else {
                setExpandedSection(isExpanded ? null : slot)
              }
            }}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                <div
                  className={`p-2 rounded-lg flex-shrink-0 ${
                    isRegular
                      ? "bg-[#4a6b7d]"
                      : "bg-[#c23a3a]/30 border border-[#c23a3a]/30"
                  }`}
                >
                  {icon}
                </div>
                <div className="min-w-0 overflow-hidden">
                  <h3 className="font-semibold text-white text-sm sm:text-base truncate">
                    {title}
                  </h3>
                  <p className="text-xs sm:text-sm text-gray-300 truncate">
                    {subtitle}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 sm:gap-3 flex-shrink-0">
                {isRegular ? (
                  (pickCount || 0) > regularCount ? (
                    <span className="px-3 py-1 bg-yellow-500/20 text-yellow-400 rounded-full text-sm font-medium whitespace-nowrap">
                      Remove {(pickCount || 0) - regularCount}
                    </span>
                  ) : pickCount === regularCount ? (
                    <span className="px-3 py-1 bg-green-500/20 text-green-400 rounded-full text-sm font-medium whitespace-nowrap">
                      Complete
                    </span>
                  ) : (
                    <span className="text-gray-300 text-sm whitespace-nowrap">
                      {regularCount - (pickCount || 0)} more needed
                    </span>
                  )
                ) : currentPick ? (
                  <span className="px-3 py-1 bg-green-500/20 text-green-400 rounded-full text-sm font-medium max-w-[150px] truncate">
                    {currentPick.songName}
                  </span>
                ) : (
                  <span className="text-gray-300 text-sm whitespace-nowrap">
                    Not selected
                  </span>
                )}
                {!isMobile && isExpanded && (
                  <ChevronUp
                    aria-hidden="true"
                    className="h-5 w-5 text-gray-400"
                  />
                )}
                {!isMobile && !isExpanded && (
                  <ChevronDown
                    aria-hidden="true"
                    className="h-5 w-5 text-gray-400"
                  />
                )}
              </div>
            </div>
          </button>
        </CardHeader>
        {!isMobile && isExpanded && (
          <CardContent id={panelId}>
            {!isRegular && currentPick && !isLocked && (
              <button
                onClick={() => handleRemovePick(slot)}
                className="mb-4 flex items-center space-x-2 px-3 py-2 bg-[#4a6b7d] rounded-lg text-sm text-white hover:bg-[#5a7b8d] transition-colors"
              >
                <X aria-hidden="true" className="h-4 w-4" />
                <span>Remove: {currentPick.songName}</span>
              </button>
            )}
            {isRegular && (pickCount || 0) > 0 && !isLocked && (
              <div className="mb-4 flex flex-wrap gap-2">
                {regularPicks.map((pick) => (
                  <button
                    key={pick.songId}
                    onClick={() => handleRemovePick("regular", pick.songId)}
                    aria-label={`Remove ${pick.songName}`}
                    className="flex items-center space-x-1 px-3 py-1.5 bg-[#4a6b7d] rounded-full text-sm text-white hover:bg-[#5a7b8d] transition-colors"
                  >
                    <span>{pick.songName}</span>
                    <X aria-hidden="true" className="h-3 w-3" />
                  </button>
                ))}
              </div>
            )}
            {isRegular && (pickCount || 0) > regularCount ? (
              <p className="text-center text-yellow-400 py-4">
                Remove {(pickCount || 0) - regularCount} regular{" "}
                {(pickCount || 0) - regularCount === 1 ? "pick" : "picks"} above
                to make room
              </p>
            ) : isRegular && pickCount === regularCount ? (
              <p className="text-center text-green-400 py-4">
                All {regularCount} regular picks selected!
              </p>
            ) : (
              renderSongList(slot)
            )}
          </CardContent>
        )}
      </Card>
    )
  }

  return (
    <div className="space-y-6 relative">
      {/* Mobile Modal */}
      {isMobile && renderMobileModal()}

      {/* Show Header - only show if not in guest mode and not hidden */}
      {!guestMode && (
        <div className="text-center">
          <ShowStatusHeading
            status={status}
            className="text-2xl sm:text-3xl font-bold font-display text-white mb-2"
            resultsHref={`/results_detail/${show.id}`}
          />
          {show.tour && <p className="text-slate-400 mb-2">{show.tour.name}</p>}
          <div className="flex flex-col sm:flex-row items-center justify-center gap-2 sm:gap-4 text-gray-400">
            <span className="flex items-center">
              <Music aria-hidden="true" className="h-4 w-4 mr-1" />
              {show.venue}
            </span>
            <span className="flex items-center">
              <MapPin aria-hidden="true" className="h-4 w-4 mr-1" />
              {show.city}
              {show.state && `, ${show.state}`}
            </span>
            <span className="flex items-center">
              <Calendar aria-hidden="true" className="h-4 w-4 mr-1" />
              {parseUTCDate(show.showDate, "MMMM d, yyyy")}
            </span>
          </div>
          {status === "open" && show.timezone && (
            <p className="text-sm text-gray-500 mt-2">
              Picks lock at{" "}
              {formatTimeOfDay(new Date(show.lockTime), show.timezone)}{" "}
              {getTimezoneAbbr(show.timezone)} on{" "}
              {parseUTCDate(show.showDate, "MMM d")}
            </p>
          )}
        </div>
      )}

      {/* Picker Content Wrapper with Overlay */}
      <div className="relative">
        {/* Mobile: Replace picker with locked message when locked */}
        {isLocked && isMobile ? (
          <div className="flex items-center justify-center py-8">
            {renderLockedPanel()}
          </div>
        ) : (
          <>
            {/* Search - only show on desktop */}
            {!isMobile && (
              // z-10 ensures focus ring isn't clipped by card below
              <div className="relative z-10 mb-6">
                <Search
                  aria-hidden="true"
                  className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-500"
                />
                <Input
                  type="text"
                  aria-label="Search songs"
                  placeholder="Search songs..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10"
                />
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery("")}
                    aria-label="Clear search"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white transition-colors"
                  >
                    <X aria-hidden="true" className="h-5 w-5" />
                  </button>
                )}
              </div>
            )}

            {savedPicksNeedUpdate && (
              <div
                role="status"
                className="mb-4 flex items-start gap-3 rounded-xl border-2 border-yellow-500/50 bg-yellow-500/10 p-3 sm:p-4"
              >
                <AlertCircle
                  aria-hidden="true"
                  className="h-5 w-5 text-yellow-500 flex-shrink-0 mt-0.5"
                />
                <div className="text-sm">
                  <p className="font-medium text-white">
                    This show now has {setCount} sets
                  </p>
                  <p className="text-gray-300">
                    {currentUpdateNeeded
                      ? `${describePickUpdateNeeded(currentUpdateNeeded)}, then update your picks.`
                      : "Click update to save your changes."}{" "}
                    Your saved picks still count until you do.
                  </p>
                </div>
              </div>
            )}

            {/* Pick Sections */}
            <div className={`space-y-4 ${isLocked ? "opacity-30" : ""}`}>
              {getOpenerSets(setCount).map((set) => (
                <div key={set}>
                  {renderPickCard(
                    openerSlot(set),
                    `${getOpenerTitle(set)} Pick`,
                    `${POINTS.OPENER} pts · ${POINTS.REGULAR} if played elsewhere`,
                    <Star
                      aria-hidden="true"
                      className="h-5 w-5 text-[#c23a3a]"
                    />,
                    openerPicks[set - 1]
                  )}
                </div>
              ))}
              {renderPickCard(
                "encore",
                "Encore Pick",
                `${POINTS.ENCORE} pts · ${POINTS.REGULAR} if played elsewhere`,
                <Star aria-hidden="true" className="h-5 w-5 text-[#c23a3a]" />,
                encorePick
              )}
              {renderPickCard(
                "regular",
                "Regular Picks",
                `1 point each (${regularPicks.length}/${regularCount} selected)`,
                <Music aria-hidden="true" className="h-5 w-5 text-white" />,
                null,
                regularPicks.length
              )}
            </div>

            {/* Desktop: Overlay on top of picker content */}
            {isLocked && !isMobile && (
              <div className="absolute inset-0 z-40 flex items-center justify-center">
                {renderLockedPanel()}
              </div>
            )}
          </>
        )}
      </div>

      {/* Submit Button / Save Status */}
      {!isLocked && (
        <div
          className={`sticky bottom-2 sm:bottom-4 z-30 bg-[#233d4d]/95 backdrop-blur-sm p-3 sm:p-4 rounded-xl border-2 shadow-lg transition-colors ${
            justSaved
              ? "border-green-500/50 bg-green-500/5"
              : hasUnsavedChanges
                ? "border-yellow-500/50 bg-yellow-500/10"
                : "border-[#4a6b7d]/60"
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1 flex items-center gap-2">
              {justSaved ||
              (isComplete && existingPicks && !hasUnsavedChanges) ? (
                <CheckCircle
                  aria-hidden="true"
                  className="h-5 w-5 text-green-500 flex-shrink-0"
                />
              ) : (
                hasUnsavedChanges && (
                  <AlertCircle
                    aria-hidden="true"
                    className="h-5 w-5 text-yellow-500 flex-shrink-0"
                  />
                )
              )}
              <div className="min-w-0">
                <p className="font-medium text-white text-sm sm:text-base">
                  {justSaved
                    ? "Picks saved!"
                    : hasUnsavedChanges
                      ? "Unsaved changes"
                      : isComplete
                        ? existingPicks
                          ? "Picks saved"
                          : "Ready to submit!"
                        : "Complete your picks"}
                </p>
                <p className="text-xs sm:text-sm text-gray-300">
                  {justSaved
                    ? "Your picks have been saved successfully"
                    : hasUnsavedChanges
                      ? isComplete
                        ? existingPicks
                          ? "Click update to save your changes"
                          : "Click submit to save your picks"
                        : `${remainingText} — not yet saved`
                      : isComplete
                        ? "All picks completed"
                        : remainingText}
                </p>
              </div>
            </div>
            <Button
              onClick={handleSubmit}
              disabled={!isComplete || isSubmitting}
              isLoading={isSubmitting}
              size="lg"
              variant="success"
              className="flex-shrink-0"
            >
              <span className="hidden sm:inline">
                {existingPicks ? "Update Picks" : "Submit Picks"}
              </span>
              <span className="sm:hidden">
                {existingPicks ? "Update" : "Submit"}
              </span>
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
