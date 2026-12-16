"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { Card } from "@/components/ui/card"
import { LoadingDonut } from "@/components/LoadingDonut"
import { format, parseISO } from "date-fns"
import { Trash2, ScrollText, ChevronDown } from "lucide-react"
import { useLiveRefresh } from "@/hooks/useLiveRefresh"
import { PickOutcomeMark } from "@/components/PickOutcomeMark"
import type { ShowStatus } from "@/lib/show-state"
import type { PickOutcome, PickRow, PickView } from "@/lib/pick-view"
import type { SetlistView, SetlistViewSong } from "@/lib/setlist-matching"
import { POINTS } from "@/lib/pick-rules"

interface Submission {
  id: string
  username?: string
}

interface Show {
  id: string
  venue: string
  city: string
  state: string
  showDate: string
  status: ShowStatus
  setCount: number
  lockTime: string
  lastScoredAt: string | null
}

interface ResultsData {
  show: Show
  submission: Submission
  pickView: PickView
  setlist: SetlistView | null
}

// How a pick's song name looks in the picks list
const SONG_CLASS: Record<PickOutcome, string> = {
  pending: "text-slate-300",
  missed: "text-slate-500",
  played: "text-green-400 font-semibold",
  slotHit: "text-green-400 font-semibold",
}

interface ResultsClientProps {
  showId: string
  isAdmin: boolean
}

export default function ResultsClient({ showId, isAdmin }: ResultsClientProps) {
  const router = useRouter()
  const [data, setData] = useState<ResultsData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState<Date>(() => new Date())
  const [deletingSubmission, setDeletingSubmission] = useState(false)
  const [showNotesOpen, setShowNotesOpen] = useState(false)

  const handleDeleteSubmission = async () => {
    if (!data?.submission?.id) {
      alert(
        "No submission found for this show. Only the user who made the submission can delete it."
      )
      return
    }

    const confirmed = confirm(
      `Are you sure you want to delete this submission for ${data.show.venue}? This action cannot be undone.`
    )

    if (!confirmed) return

    setDeletingSubmission(true)

    try {
      const response = await fetch(
        `/api/admin/delete-submission/${data.submission.id}`,
        {
          method: "DELETE",
        }
      )

      const result = await response.json()

      if (!response.ok) {
        throw new Error(result.error || "Failed to delete submission")
      }

      // Redirect back to results after deletion
      router.push("/results")
    } catch (err) {
      console.error("Delete error:", err)
      alert(err instanceof Error ? err.message : "Failed to delete submission")
    } finally {
      setDeletingSubmission(false)
    }
  }

  const fetchResults = useCallback(async () => {
    try {
      const response = await fetch(`/api/results/${showId}`)

      if (!response.ok) {
        if (response.status === 404) {
          setError("No picks found for this show")
        } else {
          setError("Failed to load results")
        }
        setLoading(false)
        return
      }

      const json = await response.json()
      setData(json)
      setError(null)
      setLastUpdated(new Date())
    } catch (err) {
      console.error("Error fetching results:", err)
      setError("Failed to load results")
    } finally {
      setLoading(false)
    }
  }, [showId])

  // Initial fetch
  useEffect(() => {
    async function load() {
      await fetchResults()
    }
    load()
  }, [showId, fetchResults])

  const isFinal = data?.show.status === "final"
  useLiveRefresh(fetchResults, !isFinal)

  // Each pick row by id, with whether it's for a slot, for the setlist badges
  const rowsById = useMemo(() => {
    const rows = new Map<string, { row: PickRow; hasSlot: boolean }>()
    if (!data) return rows
    const { openers, encore, regulars } = data.pickView
    for (const row of [...openers, ...(encore ? [encore] : [])]) {
      rows.set(row.id, { row, hasSlot: true })
    }
    for (const row of regulars) rows.set(row.id, { row, hasSlot: false })
    return rows
  }, [data])

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <LoadingDonut size="xl" label="Loading results…" />
      </div>
    )
  }

  if (error) {
    return (
      <div className="max-w-4xl mx-auto space-y-6">
        <Card className="p-6">
          <p className="text-red-400">{error}</p>
        </Card>
      </div>
    )
  }

  if (!data) {
    return null
  }

  const { show, pickView, setlist } = data
  // Parse as UTC to avoid timezone conversion issues
  // The showDate is stored as UTC midnight (e.g., "2025-07-23T00:00:00.000Z")
  // We need to display it as the actual show date, not convert to local timezone
  const showDateStr = show.showDate.split("T")[0] // Extract YYYY-MM-DD from ISO string
  const showDate = parseISO(showDateStr + "T12:00:00.000Z") // Parse at noon UTC to avoid timezone issues
  const isLive = show.status === "live"

  // Group setlist by set
  const setlistBySets = setlist?.songs?.reduce(
    (acc, song) => {
      if (!acc[song.set]) {
        acc[song.set] = []
      }
      acc[song.set].push(song)
      return acc
    },
    {} as Record<string, SetlistViewSong[]>
  )

  // The badge for a setlist song the server matched to one of the picks,
  // drawn from that pick's row so it always agrees with the picks list
  const getSongPickInfo = (song: SetlistViewSong) => {
    const match = song.pickId ? rowsById.get(song.pickId) : undefined
    if (!match) return null // Song was not picked

    const { row, hasSlot } = match
    // An opener or encore pick played outside its slot still earns regular
    // points, the slot bonus just didn't land
    const playedElsewhere = hasSlot && row.outcome === "played"
    return {
      pickType: !hasSlot
        ? "Pick"
        : playedElsewhere
          ? `${row.label} pick (played elsewhere)`
          : row.label,
      points: row.points,
      isCorrectPosition: !playedElsewhere,
    }
  }

  const renderPickRow = (row: PickRow) => (
    <div
      key={row.id}
      className="flex items-center justify-between gap-3 py-2 border-b-2 border-[#4a6b7d]/40"
    >
      <span className={SONG_CLASS[row.outcome]}>{row.songName}</span>
      <PickOutcomeMark outcome={row.outcome} points={row.points} />
    </div>
  )

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold font-display text-white">Results</h1>
        <p className="text-slate-400">
          {show.venue} • {show.city}
          {show.state && `, ${show.state}`} • {format(showDate, "MMMM d, yyyy")}
        </p>
      </div>

      {/* Status Banner */}
      <Card className="p-4 border-2 border-[#4a6b7d]/60 border-l-4 border-l-blue-500">
        <div className="flex items-center justify-between">
          <div>
            {show.status === "final" ? (
              <div className="flex items-center gap-2">
                <span className="text-green-400 text-xl">✓</span>
                <span className="text-white font-semibold">Final Score</span>
              </div>
            ) : isLive ? (
              <div className="flex items-center gap-2">
                <span className="text-yellow-400 text-xl">◐</span>
                <span className="text-white font-semibold">
                  Show In Progress
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-slate-400 text-xl">○</span>
                <span className="text-white font-semibold">
                  Waiting for Show
                </span>
              </div>
            )}
            <p className="text-sm text-slate-400 mt-1">
              {isLive && `Last updated: ${format(lastUpdated, "h:mm:ss a")}`}
              {!isLive &&
                show.status !== "final" &&
                "Scores will appear here once the show starts"}
            </p>
          </div>
          <div className="text-right">
            <div className="text-3xl font-bold text-white">
              {pickView.totalPoints || 0}
            </div>
            <div className="text-sm text-slate-400">points</div>
          </div>
        </div>
      </Card>

      {/* Show Notes - collapsible, only when phish.net has notes for this show */}
      {setlist?.setlistNotes && setlist.setlistNotes.length > 0 && (
        <Card className="border-2 border-[#4a6b7d]/60 border-l-4 border-l-cyan-500">
          <button
            onClick={() => setShowNotesOpen((open) => !open)}
            aria-expanded={showNotesOpen}
            aria-controls="show-notes-panel"
            className="w-full flex items-center justify-between p-4 sm:p-6 text-left"
          >
            <div className="flex items-center gap-2">
              <ScrollText
                aria-hidden="true"
                className="h-5 w-5 text-cyan-400"
              />
              <h2 className="text-lg font-bold font-display text-white">
                Show Notes
              </h2>
            </div>
            <ChevronDown
              aria-hidden="true"
              className={`h-5 w-5 text-slate-400 transition-transform ${
                showNotesOpen ? "rotate-180" : ""
              }`}
            />
          </button>
          {showNotesOpen && (
            <div
              id="show-notes-panel"
              className="px-4 pb-4 sm:px-6 sm:pb-6 -mt-2"
            >
              <p className="text-sm text-slate-300 whitespace-pre-line leading-relaxed">
                {setlist.setlistNotes}
              </p>
            </div>
          )}
        </Card>
      )}

      {/* Setlist and Picks - Side by side on wide screens */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Setlist */}
        {setlist && setlist.songs && setlist.songs.length > 0 && (
          <Card className="p-6">
            <h2 className="text-xl font-bold font-display text-white mb-4">
              Setlist
            </h2>
            <div className="space-y-4">
              {Object.entries(setlistBySets || {}).map(([setName, songs]) => (
                <div key={setName}>
                  <h3 className="text-sm font-semibold text-slate-400 uppercase mb-2">
                    {setName}
                  </h3>
                  <div className="space-y-1">
                    {songs.map((song, idx) => {
                      const pickInfo = getSongPickInfo(song)
                      return (
                        <div
                          key={idx}
                          className="flex items-center gap-3 py-1.5 border-b-2 border-[#4a6b7d]/40"
                        >
                          <span className="text-slate-500 w-6 text-right text-sm">
                            {song.position}
                          </span>
                          {pickInfo ? (
                            <span
                              className={`text-xl ${pickInfo.isCorrectPosition ? "text-green-400" : "text-yellow-400"}`}
                            >
                              ✓
                            </span>
                          ) : (
                            <span className="text-xl text-slate-600">-</span>
                          )}
                          <span
                            className={
                              pickInfo
                                ? "text-white font-medium"
                                : "text-slate-300"
                            }
                          >
                            {song.song}
                          </span>
                          {song.footnote && song.footnote.length > 0 && (
                            <span
                              className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-cyan-500/20 text-cyan-400 text-[10px] font-bold cursor-help shrink-0 -translate-y-1"
                              title={song.footnote}
                            >
                              *
                            </span>
                          )}
                          {pickInfo && (
                            <>
                              <span
                                className={`text-xs px-2 py-0.5 rounded-full ${
                                  pickInfo.isCorrectPosition
                                    ? "bg-green-500/20 text-green-400"
                                    : "bg-yellow-500/20 text-yellow-400"
                                }`}
                              >
                                {pickInfo.pickType}
                              </span>
                              {pickInfo.points > 0 && (
                                <span className="ml-auto text-green-400 font-semibold text-sm">
                                  +{pickInfo.points}
                                </span>
                              )}
                            </>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}

        {/* Your Picks Summary */}
        <Card className="p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-bold font-display text-white">
              {data?.submission?.username && isAdmin
                ? `${data.submission.username}'s Picks`
                : "Your Picks"}
            </h2>
            {isAdmin && data?.submission && (
              <button
                onClick={handleDeleteSubmission}
                disabled={deletingSubmission}
                className="inline-flex items-center gap-2 px-3 py-2 text-sm text-red-400 hover:text-red-300 transition-all disabled:opacity-50 disabled:cursor-not-allowed border-2 border-red-500/30 hover:border-red-500/50 rounded-lg"
                title="Delete this submission"
              >
                {deletingSubmission ? (
                  <>
                    <LoadingDonut size="xs" color="currentColor" />
                    Deleting...
                  </>
                ) : (
                  <>
                    <Trash2 aria-hidden="true" className="h-4 w-4" />
                    Delete Submission
                  </>
                )}
              </button>
            )}
          </div>

          {/* Openers - one per set */}
          {pickView.openers.map((row) => (
            <div key={row.id} className="mb-6">
              <h3 className="text-sm font-semibold text-slate-400 uppercase mb-2">
                {row.label} ({POINTS.OPENER} pts)
              </h3>
              {renderPickRow(row)}
            </div>
          ))}

          {/* Encore */}
          <div className="mb-6">
            <h3 className="text-sm font-semibold text-slate-400 uppercase mb-2">
              Encore ({POINTS.ENCORE} pts)
            </h3>
            {pickView.encore && renderPickRow(pickView.encore)}
          </div>

          {/* Regular Picks */}
          <div>
            <h3 className="text-sm font-semibold text-slate-400 uppercase mb-2">
              Regular Picks (1 pt each)
            </h3>
            <div className="space-y-2">
              {pickView.regulars.map(renderPickRow)}
            </div>
          </div>
        </Card>
      </div>
    </div>
  )
}
