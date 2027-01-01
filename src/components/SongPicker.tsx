"use client"

import { useState, useMemo, useEffect, useRef } from "react"
import { createPortal } from "react-dom"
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
import { InviteFriendsModal } from "@/components/InviteFriendsModal"
import { ShowStatusHeading } from "@/components/ShowStatusHeading"
import { useShowStatus } from "@/hooks/useShowStatus"
import type { ClientShow } from "@/lib/client-show"
import type { PickerSong } from "@/lib/picker-songs"
import { laterStatus, type ShowStatus } from "@/lib/show-state"
import {
  getTimezoneAbbr,
  parseUTCDate,
  formatTimeOfDay,
} from "@/lib/date-utils"
import { useFocusTrap } from "@/hooks/useFocusTrap"
import { useLiveRefresh } from "@/hooks/useLiveRefresh"
import { PickOutcomeMark } from "@/components/PickOutcomeMark"
import type { PickOutcome, PickRow, PickView } from "@/lib/pick-view"
import type { ShowResults } from "@/lib/show-results"
import { track } from "@/lib/analytics"
import {
  carryInvitePrompt,
  claimInvitePrompt,
  dropCarriedInvitePrompt,
  isInvitePromptCarried,
  settleCarriedInvitePrompt,
} from "@/lib/invitePrompt"
import {
  GUEST_DRAFT_ID,
  clearAllGuestDrafts,
  clearOtherGuestDrafts,
  clearPickDraft,
  readPickDraft,
  writePickDraft,
} from "@/lib/pickDraft"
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
import {
  rotationOf,
  showsAgo,
  songsByRotation,
  type Rotation,
} from "@/lib/song-rotation"

// The filter above the song list, in order. There's none for songs in rotation:
// the list starts with them, so it would look the same as All
const ROTATION_FILTERS: { value: Rotation | null; label: string }[] = [
  { value: null, label: "All" },
  { value: "rare", label: "Rare" },
  { value: "bustOut", label: "Bust-outs" },
]

/** When a song was last played, for its row; null when we don't know. */
function lastPlayedLabel(song: PickerSong): string | null {
  if (song.playedThisRun) return "played this run"
  const ago = showsAgo(song)
  if (ago === null) return null
  return `${ago} ${ago === 1 ? "show" : "shows"} ago`
}

// A pick being made or edited. How a saved pick is doing is the pick view
interface Pick {
  songId: string
  songName: string
  pickType: "OPENER" | "ENCORE" | "REGULAR"
  openerSet?: number | null
}

// How an opener or encore pick's row and a regular pick's chip look in
// the locked panel
const SLOT_PICK_CLASS: Record<PickOutcome, string> = {
  pending: "bg-white/[0.05] border border-white/10",
  missed: "bg-red-500/10 border border-red-500/30",
  played: "bg-yellow-500/10 border border-yellow-500/30",
  slotHit: "bg-green-500/10 border border-green-500/30",
}

const REGULAR_PICK_CLASS: Record<PickOutcome, string> = {
  pending: "bg-white/[0.08] text-gray-200",
  missed: "bg-slate-700 text-slate-400",
  played: "bg-green-500/20 text-green-400",
  slotHit: "bg-green-500/20 text-green-400",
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
  songs: PickerSong[]
  existingPicks?: Pick[]
  /** How the saved picks are doing, for the locked panel */
  pickView?: PickView
  guestMode?: boolean
  onGuestSubmit?: (picks: Pick[]) => void
  onSubmitSuccess?: () => void
  userId?: string
}

export function SongPicker({
  show,
  songs,
  existingPicks,
  pickView,
  guestMode = false,
  onGuestSubmit,
  onSubmitSuccess,
  userId,
}: SongPickerProps) {
  const router = useRouter()
  const setCount = show.setCount
  const regularCount = getRegularPickCount(setCount)
  const [searchQuery, setSearchQuery] = useState("")
  const [hidePlayedThisRun, setHidePlayedThisRun] = useState(false)
  // Which songs to list, for the slot being picked. Null lists them all
  const [rotation, setRotation] = useState<Rotation | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [expandedSection, setExpandedSection] = useState<Slot | null>(
    openerSlot(1)
  )
  const [isMobile, setIsMobile] = useState(false)
  const [mobileModalOpen, setMobileModalOpen] = useState<Slot | null>(null)
  const [justSaved, setJustSaved] = useState(false)
  const [isInviteOpen, setIsInviteOpen] = useState(false)
  const mobileModalRef = useRef<HTMLDivElement>(null)
  const trackedStartRef = useRef(false)
  const mostPickedRef = useRef(0)
  // The locked panel's pick view from the last refresh. Until then the
  // panel shows the one the page loaded with.
  const [livePickView, setLivePickView] = useState<PickView>()
  // The status from the last refresh, so the header goes live, then final,
  // without a reload. It never moves the show back (`laterStatus()`).
  const [polledStatus, setPolledStatus] = useState<ShowStatus>("open")
  const status = laterStatus(useShowStatus(show), polledStatus)
  const isLocked = status !== "open"
  const isFinal = status === "final"
  // The save bar's invite line, after a player's first save on a tour. That
  // save may have been on /pick/[showId], which then redirected here.
  const tourId = show.tour?.id
  const [showInvitePrompt, setShowInvitePrompt] = useState(
    () => !isLocked && isInvitePromptCarried(tourId)
  )
  useEffect(() => {
    settleCarriedInvitePrompt(showInvitePrompt)
    // Only as this picker opens: later changes aren't about the redirect
    // oxlint-disable-next-line react/exhaustive-deps
  }, [])
  const activeModalSlot = isLocked ? null : mobileModalOpen

  // Keep the locked panel's scores current until the show is final. Reads
  // our database (/api/results), never phish.net.
  const refreshPickView = async () => {
    try {
      const res = await fetch(`/api/results/${show.id}`)
      if (!res.ok) return
      const data: ShowResults = await res.json()
      // An answer without a submission (signed out since the page loaded)
      // has no picks to show: keep the ones on screen
      if (data.submission) setLivePickView(data.pickView)
      setPolledStatus(data.show.status)
    } catch (err) {
      console.error("Error refreshing live scoring:", err)
    }
  }
  useLiveRefresh(
    refreshPickView,
    isLocked && !guestMode && pickView !== undefined && !isFinal
  )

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

  const draftOwner = guestMode ? GUEST_DRAFT_ID : userId
  const restoredDraftKeyRef = useRef<string | null>(null)
  const [draftHydrated, setDraftHydrated] = useState(false)

  // Restore an unsaved draft from localStorage once per (owner, show) pair.
  // A player who picked as a guest before signing in gets those picks, unless
  // they already have saved picks for the show: those are kept.
  // This runs post-mount rather than in the useState initializers above
  // because those also run during SSR (no `window`) - reading localStorage
  // there would make the client's first hydration render disagree with the
  // server-rendered markup. Doing it here means one extra render right
  // after mount (a brief flash to the restored picks), which is an
  // acceptable tradeoff for avoiding hydration mismatches.
  useEffect(() => {
    const restoreDraft = () => {
      if (!draftOwner) return
      if (isLocked) {
        clearPickDraft(GUEST_DRAFT_ID, show.id)
        return
      }
      // Wait for the song catalog to actually load before restoring - an
      // empty `songs` list (e.g. a transient fetch failure on the client
      // picks page, which starts `songs` at []) would make every stored
      // pick look invalid and mark the draft hydrated with nothing
      // restored, letting the persist effect below wipe a real draft.
      if (songs.length === 0) return

      const key = `${draftOwner}:${show.id}`
      if (restoredDraftKeyRef.current === key) return
      restoredDraftKeyRef.current = key

      const validSongIds = new Set(songs.map((s) => s.id))
      const read = (owner: string) =>
        readPickDraft(owner, show.id, validSongIds, setCount)
      const guestDraft = guestMode ? null : read(GUEST_DRAFT_ID)
      const draft = (!existingPicks && guestDraft) || read(draftOwner)
      if (guestMode) clearOtherGuestDrafts(show.id)
      else clearAllGuestDrafts()

      if (existingPicks && guestDraft) {
        toast.info(
          "You already have picks saved for this show, so we kept them"
        )
      }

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
          // These were tracked when they were picked, so count on from them
          trackedStartRef.current = true
          mostPickedRef.current = Math.max(
            existingPicks?.length ?? 0,
            [
              ...draft.openerPicks,
              draft.encorePick,
              ...draft.regularPicks,
            ].filter(Boolean).length
          )
          toast.info("Restored your unsaved picks from last time")
        }
      }

      setDraftHydrated(true)
    }

    restoreDraft()
    // oxlint-disable-next-line react/exhaustive-deps
  }, [draftOwner, show.id, guestMode, isLocked, songs.length])

  // Persist every pick change once the initial restore pass has run.
  // Gated on `draftHydrated` so this effect doesn't overwrite the
  // just-restored draft with the stale pre-restore values on mount.
  // A draft is only ever unsaved changes: once the picks on screen match
  // the saved ones (such as the /picks page a save redirects to) it's
  // dropped, so a later visit never restores picks that were already
  // saved, or that have since been replaced from another device.
  useEffect(() => {
    if (isLocked || !draftOwner || !draftHydrated) return
    if (!hasUnsavedChanges) {
      clearPickDraft(draftOwner, show.id)
      return
    }
    writePickDraft(draftOwner, show.id, {
      openerPicks,
      encorePick,
      regularPicks,
    })
  }, [
    draftOwner,
    show.id,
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

  // Each slot starts from every song, so a filter left on for the last one
  // never makes songs seem to be missing
  const openSection = (slot: Slot | null) => {
    setExpandedSection(slot)
    setRotation(null)
  }

  // Close the mobile modal and clear its search field and filter together, so
  // both always start fresh next time the modal opens.
  const closeMobileModal = () => {
    setMobileModalOpen(null)
    setSearchQuery("")
    setRotation(null)
  }

  useFocusTrap(mobileModalRef, activeModalSlot !== null, closeMobileModal)

  const playedThisRunCount = useMemo(
    () => songs.filter((song) => song.playedThisRun).length,
    [songs]
  )
  const hasRotations = useMemo(
    () => songs.some((song) => rotationOf(song)),
    [songs]
  )

  // A search looks through every song, whatever is hidden or filtered out, so
  // no song ever seems to be missing
  const filteredSongs = useMemo(() => {
    if (!searchQuery) {
      const listed = rotation ? songsByRotation(songs, rotation) : songs
      return hidePlayedThisRun
        ? listed.filter((song) => !song.playedThisRun)
        : listed
    }
    const query = searchQuery.toLowerCase()
    return songs.filter(
      (song) =>
        song.name.toLowerCase().includes(query) ||
        song.artist.toLowerCase().includes(query)
    )
  }, [songs, searchQuery, hidePlayedThisRun, rotation])

  // A new search or filter starts from its first song, however far down the
  // list was
  const songListRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (songListRef.current) songListRef.current.scrollTop = 0
  }, [searchQuery, rotation])

  // The phone picker keeps regular picks on one line, scrolled to the newest
  const regularPicksRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const line = regularPicksRef.current
    if (line) line.scrollLeft = line.scrollWidth
  }, [regularPicks.length, mobileModalOpen])

  // Get all selected song IDs
  const selectedSongIds = useMemo(() => {
    const ids = new Set<string>()
    openerPicks.forEach((p) => p && ids.add(p.songId))
    if (encorePick) ids.add(encorePick.songId)
    regularPicks.forEach((p) => ids.add(p.songId))
    return ids
  }, [openerPicks, encorePick, regularPicks])

  // Until the first choice this only notes where the visit starts from, so
  // saved picks don't count as progress. A restored draft sets its own count
  // above.
  const pickedCount = selectedSongIds.size
  useEffect(() => {
    if (pickedCount <= mostPickedRef.current) return
    mostPickedRef.current = pickedCount
    if (!trackedStartRef.current) return
    track("picks_progressed", {
      show_id: show.id,
      guest: guestMode,
      picked: pickedCount,
      total: setCount + 1 + regularCount,
    })
  }, [pickedCount, show.id, guestMode, setCount, regularCount])

  const handleSelectSong = (song: PickerSong, slot: Slot) => {
    if (isLocked) return

    if (!trackedStartRef.current) {
      trackedStartRef.current = true
      track("picks_started", {
        show_id: show.id,
        guest: guestMode,
        editing: !!existingPicks,
      })
    }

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
        openSection(openerSet < setCount ? openerSlot(openerSet + 1) : "encore")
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
        openSection("regular")
      }
    } else {
      if (regularPicks.length < regularCount) {
        setRegularPicks([...regularPicks, pick])
        if (regularPicks.length === regularCount - 1) {
          if (isMobile) {
            closeMobileModal()
          } else {
            openSection(null)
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

  const dismissInvitePrompt = () => {
    setShowInvitePrompt(false)
    // Dismissed before the redirect to /picks finished
    dropCarriedInvitePrompt()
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
      track("guest_signup_prompted", { show_id: show.id })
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
        const promptInvite =
          !!userId &&
          !!tourId &&
          claimInvitePrompt(userId, tourId, !!existingPicks)
        setShowInvitePrompt(promptInvite)
        track("picks_saved", {
          show_id: show.id,
          guest: false,
          editing: !!existingPicks,
        })

        toast.success(data.message || "Picks submitted successfully!")

        // If onSubmitSuccess callback is provided, call it instead of redirecting
        if (onSubmitSuccess) {
          onSubmitSuccess()
        } else {
          if (promptInvite && window.location.pathname !== "/picks") {
            carryInvitePrompt(userId, tourId)
          }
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

  // A song played this run is never rare or a bust-out, so those filters have
  // none to hide
  const showsHideLine = playedThisRunCount > 0 && rotation === null

  const labelColor = (song: PickerSong, isSelected: boolean) => {
    if (isSelected) return "text-gray-400"
    // Dimmed along with the rest of its row
    if (song.playedThisRun) return ""
    return "text-gray-300"
  }

  const renderSongList = (slot: Slot, heightClass: string) => (
    <>
      {hasRotations && !searchQuery && (
        <div
          role="group"
          aria-label="Filter songs"
          className="mb-1 flex flex-shrink-0 gap-1 overflow-x-auto p-1"
        >
          {ROTATION_FILTERS.map(({ value, label }) => (
            <button
              key={label}
              type="button"
              aria-pressed={rotation === value}
              onClick={() => setRotation(value)}
              className={`flex-shrink-0 whitespace-nowrap rounded-full px-2.5 py-2 text-sm font-medium transition-colors ${
                rotation === value
                  ? "bg-white text-[#233d4d]"
                  : "bg-white/10 text-white hover:bg-white/20"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {showsHideLine && !searchQuery && (
        <div className="mb-1 flex flex-shrink-0 items-center justify-between gap-2 pl-4 pr-1 text-sm text-gray-300">
          <span>
            {playedThisRunCount} {playedThisRunCount === 1 ? "song" : "songs"}{" "}
            {hidePlayedThisRun ? "from this run hidden" : "played this run"}
          </span>
          <button
            type="button"
            onClick={() => setHidePlayedThisRun(!hidePlayedThisRun)}
            aria-label={`${hidePlayedThisRun ? "Show" : "Hide"} songs played this run`}
            className="rounded-lg px-3 py-2.5 font-medium text-white underline underline-offset-2 transition-colors hover:text-gray-300"
          >
            {hidePlayedThisRun ? "Show" : "Hide"}
          </button>
        </div>
      )}
      <div
        ref={songListRef}
        className={`${heightClass} overflow-y-auto space-y-1 p-1`}
      >
        {filteredSongs.length === 0 ? (
          <p className="text-center text-gray-400 py-4">No songs found</p>
        ) : (
          filteredSongs.map((song) => {
            const isSelected = selectedSongIds.has(song.id)
            const isDisabled = isSelected || isLocked
            const label = lastPlayedLabel(song)

            return (
              <button
                key={song.id}
                onClick={() => !isDisabled && handleSelectSong(song, slot)}
                disabled={isDisabled}
                aria-pressed={isSelected}
                className={`w-full text-left px-3 py-2 rounded-lg transition-all ${
                  isSelected
                    ? "bg-[#1e3340]/60 text-gray-400 cursor-not-allowed"
                    : `hover:bg-white/[0.08] focus:bg-white/[0.08] focus:outline-none focus:ring-2 focus:ring-[#c23a3a]/50 ${
                        song.playedThisRun
                          ? "text-white/55 hover:text-white focus:text-white"
                          : "text-white"
                      }`
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-medium flex-1 min-w-0 truncate">
                    {song.name}
                  </p>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    {label && (
                      <span
                        className={`text-xs whitespace-nowrap ${labelColor(song, isSelected)}`}
                      >
                        {label}
                      </span>
                    )}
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
    </>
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
    const showsSongList = !isRegular || picks.length < regularCount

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
          // A set height while the songs show, so the search box stays put as a
          // search narrows them
          className={`bg-[#233d4d] w-full max-w-2xl rounded-lg ${
            showsSongList ? "h-[90dvh]" : "max-h-[90dvh]"
          } flex flex-col border border-white/10`}
        >
          {/* Modal Header */}
          <div className="flex items-center justify-between p-4 border-b border-white/10">
            <h2
              id="mobile-picker-modal-title"
              className="text-xl font-semibold text-white"
            >
              {title}
            </h2>
            <button
              onClick={closeMobileModal}
              aria-label="Close"
              className="p-2 hover:bg-white/[0.08] rounded-lg transition-colors"
            >
              <X aria-hidden="true" className="h-5 w-5 text-gray-400" />
            </button>
          </div>

          {/* Current Selection */}
          {!isRegular && currentPick && (
            <div className="p-4 border-b border-white/10">
              <button
                onClick={() => handleRemovePick(slot)}
                className="w-full flex items-center justify-between px-4 py-3 bg-white/10 border border-white/10 rounded-lg text-white hover:bg-white/20 transition-colors"
              >
                <span>Current: {currentPick.songName}</span>
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>
          )}

          {isRegular && picks.length > 0 && (
            <div className="px-4 py-3 border-b border-white/10">
              <p className="text-sm text-gray-400 mb-2">
                Selected ({picks.length}/{regularCount}):
              </p>
              <div
                ref={regularPicksRef}
                className="-mx-4 flex gap-2 overflow-x-auto px-4 py-1"
              >
                {picks.map((pick) => (
                  <button
                    key={pick.songId}
                    onClick={() => handleRemovePick("regular", pick.songId)}
                    aria-label={`Remove ${pick.songName}`}
                    className="flex flex-shrink-0 items-center space-x-1 whitespace-nowrap px-3 py-1.5 bg-white/10 border border-white/10 rounded-full text-sm text-white hover:bg-white/20 transition-colors"
                  >
                    <span>{pick.songName}</span>
                    <X aria-hidden="true" className="h-3 w-3" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Search */}
          <div className="p-4 border-b border-white/10">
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
                className="pl-10 placeholder:text-white/60"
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
          <div className="flex min-h-0 flex-1 flex-col px-4 py-4">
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
              renderSongList(slot, "min-h-0 flex-1")
            )}
          </div>
        </div>
      </div>
    )
  }

  const renderLockedPanel = () => {
    const view = livePickView ?? pickView

    if (!view) {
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
                    ? "inline-flex items-center gap-2 px-4 py-2 bg-white/[0.07] hover:bg-white/[0.12] text-white font-semibold rounded-lg border border-white/15 transition-colors"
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

    const renderSlotPick = (row: PickRow) => (
      <div
        key={row.id}
        className={`flex items-center gap-2 px-3 py-2 rounded-lg ${SLOT_PICK_CLASS[row.outcome]}`}
      >
        <Star
          aria-hidden="true"
          className="h-4 w-4 text-[#c23a3a] flex-shrink-0"
        />
        <span className="text-xs text-gray-400 flex-shrink-0">{row.label}</span>
        <span className="text-sm text-white truncate flex-1 text-left">
          {row.songName}
        </span>
        <span className="text-xs">
          <PickOutcomeMark outcome={row.outcome} points={row.points} hasSlot />
        </span>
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
            {view.openers.map(renderSlotPick)}
            {view.encore && renderSlotPick(view.encore)}
            {view.regulars.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {view.regulars.map((row) => (
                  <span
                    key={row.id}
                    className={`px-3 py-1 rounded-full text-xs flex items-center gap-1.5 ${REGULAR_PICK_CLASS[row.outcome]}`}
                  >
                    <span>{row.songName}</span>
                    <PickOutcomeMark
                      outcome={row.outcome}
                      points={row.points}
                    />
                  </span>
                ))}
              </div>
            )}
          </div>

          {status === "live" || isFinal ? (
            <div className="inline-flex items-center space-x-2 px-6 py-3 bg-white/[0.07] rounded-xl border border-white/15 mb-6">
              <span className="text-gray-300 font-medium">
                {isFinal ? "Final score:" : "Score so far:"}
              </span>
              <span className="text-white font-bold text-lg">
                {view.totalPoints ?? 0} pts
              </span>
            </div>
          ) : (
            <div className="inline-flex items-center space-x-3 px-6 py-3 bg-white/[0.07] rounded-xl border border-white/15 mb-6">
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
                openSection(isExpanded ? null : slot)
              }
            }}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                <div
                  className={`p-2 rounded-lg flex-shrink-0 ${
                    isRegular
                      ? "bg-white/10 border border-white/10"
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
                className="mb-4 flex items-center space-x-2 px-3 py-2 bg-white/10 border border-white/10 rounded-lg text-sm text-white hover:bg-white/20 transition-colors"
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
                    className="flex items-center space-x-1 px-3 py-1.5 bg-white/10 border border-white/10 rounded-full text-sm text-white hover:bg-white/20 transition-colors"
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
              renderSongList(slot, "max-h-64")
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
            <p className="text-sm text-slate-400 mt-2">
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
                  className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400"
                />
                <Input
                  type="text"
                  aria-label="Search songs"
                  placeholder="Search songs..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10 placeholder:text-white/60"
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
          className={`sticky bottom-2 sm:bottom-4 z-30 bg-[#223b4a]/90 backdrop-blur-xl p-3 sm:p-4 rounded-2xl border shadow-[inset_0_1px_0_rgb(255_255_255/0.08),0_20px_40px_-12px_rgb(4_12_18/0.9)] transition-colors ${
            justSaved
              ? "border-green-500/50"
              : hasUnsavedChanges
                ? "border-yellow-500/60"
                : "border-white/10"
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
          {showInvitePrompt && (
            <div className="mt-3 flex items-center justify-between gap-3 border-t border-white/10 pt-2 text-xs sm:text-sm text-gray-300">
              <p>
                Know someone who&apos;d call it better?{" "}
                <button
                  type="button"
                  onClick={() => setIsInviteOpen(true)}
                  className="py-1 font-medium text-white underline underline-offset-2 transition-colors hover:text-gray-300"
                >
                  Invite them
                </button>
              </p>
              <button
                type="button"
                onClick={dismissInvitePrompt}
                aria-label="Dismiss invite suggestion"
                className="-mr-1 flex-shrink-0 rounded-lg p-2 text-gray-400 transition-colors hover:text-white"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Outside the save bar, whose backdrop blur would trap a fixed modal */}
      {isInviteOpen &&
        createPortal(
          <InviteFriendsModal
            source="picks_saved"
            onClose={() => setIsInviteOpen(false)}
          />,
          document.body
        )}
    </div>
  )
}
