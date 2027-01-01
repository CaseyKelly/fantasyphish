"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { RefreshCw } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { LoadingDonut } from "@/components/LoadingDonut"
import { parseUTCDate } from "@/lib/date-utils"

interface FinalShowRow {
  id: string
  venue: string
  city: string | null
  state: string | null
  showDate: string
  submissionCount: number
}

interface RescoreResult {
  setlistChanged: boolean
  totalsChanged: number
}

/** What a rescore did, for the admin who asked for it. */
export function rescoreMessage(
  venue: string,
  { setlistChanged, totalsChanged }: RescoreResult
): string {
  if (totalsChanged > 0) {
    return `${venue} rescored: ${totalsChanged} ${totalsChanged === 1 ? "player's" : "players'"} points changed`
  }
  return setlistChanged
    ? `${venue} has a corrected setlist, but nobody's points changed`
    : `No changes: phish.net's setlist for ${venue} is the same`
}

export default function RescoreShows({ shows }: { shows: FinalShowRow[] }) {
  const router = useRouter()
  const [rescoringId, setRescoringId] = useState<string | null>(null)

  const handleRescore = async (show: FinalShowRow) => {
    const date = parseUTCDate(show.showDate, "MMMM d, yyyy")
    const confirmed = confirm(
      `Rescore ${show.venue} on ${date}? This gets the latest setlist from phish.net and updates everyone's points to match.`
    )
    if (!confirmed) return

    setRescoringId(show.id)

    try {
      const response = await fetch("/api/admin/rescore-show", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ showId: show.id }),
      })
      const result = await response.json()

      if (!response.ok) {
        throw new Error(result.error || "Failed to rescore show")
      }

      toast.success(rescoreMessage(show.venue, result))
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to rescore show")
    } finally {
      setRescoringId(null)
    }
  }

  if (shows.length === 0) {
    return (
      <Card className="p-6">
        <p className="text-slate-400">No final shows yet.</p>
      </Card>
    )
  }

  return (
    <div className="space-y-3">
      {shows.map((show) => (
        <Card key={show.id} className="border-2 border-[#4a6b7d]/60">
          <CardContent className="flex items-center justify-between gap-4 flex-wrap">
            <div>
              <div className="text-white font-semibold">
                {show.venue}
                {show.city && ` • ${show.city}`}
                {show.state && `, ${show.state}`}
              </div>
              <div className="text-sm text-slate-400">
                {parseUTCDate(show.showDate, "MMMM d, yyyy")} •{" "}
                {show.submissionCount} submission
                {show.submissionCount === 1 ? "" : "s"}
              </div>
            </div>

            <button
              onClick={() => handleRescore(show)}
              disabled={rescoringId !== null}
              className="inline-flex items-center gap-2 px-4 py-2 bg-blue-500/20 hover:bg-blue-500/30 text-blue-400 hover:text-blue-300 rounded-lg border-2 border-blue-500/30 hover:border-blue-500/50 transition-all disabled:opacity-50 disabled:cursor-not-allowed font-medium"
            >
              {rescoringId === show.id ? (
                <>
                  <LoadingDonut size="xs" color="currentColor" />
                  Rescoring...
                </>
              ) : (
                <>
                  <RefreshCw className="h-4 w-4" />
                  Rescore
                </>
              )}
            </button>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
