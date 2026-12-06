"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { format, parseISO } from "date-fns"
import { Archive, Play, RefreshCw, Trophy } from "lucide-react"
import type { TourStatus } from "@prisma/client"
import type { TourAction } from "@/lib/tour-status"
import { Card, CardContent } from "@/components/ui/card"
import { LoadingDonut } from "@/components/LoadingDonut"

export interface TourRow {
  id: string
  name: string
  status: TourStatus
  startDate: string
  endDate: string | null
  showCount: number
  finalShowCount: number
  playerCount: number
  /** The tour's next step, null once closed */
  action: TourAction | null
  /** Why the next step can't be taken yet */
  blocker: string | null
  /** Who completing would award, for the confirm dialog */
  podium: { username: string; rank: number; totalPoints: number }[]
}

interface ToursClientProps {
  tours: TourRow[]
  activeTourName: string | null
  completedTourName: string | null
}

const STATUS_LABEL: Record<TourStatus, string> = {
  FUTURE: "Upcoming",
  ACTIVE: "Active",
  COMPLETED: "Completed",
  CLOSED: "Closed",
}

const STATUS_TONE: Record<TourStatus, string> = {
  FUTURE: "bg-slate-500/20 text-slate-300 border-slate-500/40",
  ACTIVE: "bg-green-500/20 text-green-300 border-green-500/40",
  COMPLETED: "bg-yellow-500/20 text-yellow-300 border-yellow-500/40",
  CLOSED: "bg-slate-700/40 text-slate-400 border-slate-600/40",
}

const ACTION_BUTTON: Record<
  TourAction,
  { label: string; busy: string; icon: typeof Play }
> = {
  activate: { label: "Activate", busy: "Activating...", icon: Play },
  complete: { label: "Complete", busy: "Completing...", icon: Trophy },
  close: { label: "Close", busy: "Closing...", icon: Archive },
}

const PLACE = ["1st", "2nd", "3rd"]

function formatDate(iso: string): string {
  return format(parseISO(iso.split("T")[0] + "T12:00:00.000Z"), "MMM d, yyyy")
}

/** What the confirm dialog says each step will do. */
export function confirmMessage(
  tour: TourRow,
  action: TourAction,
  { activeTourName, completedTourName }: Omit<ToursClientProps, "tours">
): string {
  const noUndo = "This can't be undone."
  switch (action) {
    case "activate": {
      const leaderboard = completedTourName
        ? `It goes on the main leaderboard once its first show locks or you close ${completedTourName}, whichever comes first; until then the leaderboard shows ${completedTourName}'s final results.`
        : "It goes on the main leaderboard now."
      return `Activate ${tour.name}?\n\n${leaderboard} Scoring runs while it's active.\n\n${noUndo}`
    }
    case "complete": {
      const podium = tour.podium
        .map(
          (p) => `  ${PLACE[p.rank - 1]}: ${p.username} (${p.totalPoints} pts)`
        )
        .join("\n")
      return `Complete ${tour.name}?\n\nThese players get placement achievements:\n${podium}\n\nThe main leaderboard shows its final results until you close it. ${noUndo}`
    }
    case "close": {
      const next = activeTourName
        ? `The main leaderboard moves on to ${activeTourName}.`
        : "No tour is active, so the main leaderboard will be empty until you activate one."
      return `Close ${tour.name}?\n\nIt moves to History. ${next}\n\n${noUndo}`
    }
  }
}

function SyncButton() {
  const router = useRouter()
  const [syncing, setSyncing] = useState(false)

  const handleSync = async () => {
    setSyncing(true)
    try {
      const response = await fetch("/api/admin/sync-tours", { method: "POST" })
      const result = await response.json()
      if (!response.ok) {
        throw new Error(result.error || "Failed to sync tours")
      }
      toast.success(
        `Synced: ${result.totalToursCreated} new tours, ${result.totalShowsCreated} new shows, ${result.totalShowsUpdated} shows updated`
      )
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to sync tours")
    } finally {
      setSyncing(false)
    }
  }

  return (
    <button
      onClick={handleSync}
      disabled={syncing}
      className="inline-flex items-center gap-2 px-3 py-1.5 text-sm text-slate-300 hover:text-white rounded-lg border-2 border-[#4a6b7d]/60 hover:border-[#5a7b8d] transition-all disabled:opacity-50 disabled:cursor-not-allowed"
    >
      {syncing ? (
        <LoadingDonut size="xs" color="currentColor" />
      ) : (
        <RefreshCw className="h-4 w-4" />
      )}
      {syncing ? "Syncing..." : "Sync from phish.net"}
    </button>
  )
}

export default function ToursClient({
  tours,
  activeTourName,
  completedTourName,
}: ToursClientProps) {
  const router = useRouter()
  const [busyId, setBusyId] = useState<string | null>(null)

  const openTours = tours.filter((tour) => tour.status !== "CLOSED")
  // Most recent first: the one just closed is the one worth seeing
  const closedTours = tours.filter((tour) => tour.status === "CLOSED").reverse()

  const handleAction = async (tour: TourRow, action: TourAction) => {
    const confirmed = confirm(
      confirmMessage(tour, action, { activeTourName, completedTourName })
    )
    if (!confirmed) return

    setBusyId(tour.id)
    try {
      const response = await fetch("/api/admin/tour-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tourId: tour.id, action }),
      })
      const result = await response.json()
      if (!response.ok) {
        throw new Error(result.error || "Failed to change tour status")
      }
      toast.success(
        `${tour.name} is ${STATUS_LABEL[result.tour.status as TourStatus].toLowerCase()}`
      )
      router.refresh()
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to change tour status"
      )
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <SyncButton />
      </div>

      {openTours.length === 0 && (
        <Card className="p-6">
          <p className="text-slate-400">
            No upcoming or active tours. Sync from phish.net to bring in the
            next one.
          </p>
        </Card>
      )}

      <div className="space-y-3">
        {openTours.map((tour) => {
          const button = tour.action ? ACTION_BUTTON[tour.action] : null
          const busy = busyId === tour.id
          return (
            <Card key={tour.id} className="border-2 border-[#4a6b7d]/60">
              <CardContent className="flex items-center justify-between gap-4 flex-wrap">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-white font-semibold">
                      {tour.name}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-xs font-medium ${STATUS_TONE[tour.status]}`}
                    >
                      {STATUS_LABEL[tour.status]}
                    </span>
                  </div>
                  <div className="text-sm text-slate-400">
                    {formatDate(tour.startDate)}
                    {tour.endDate && ` – ${formatDate(tour.endDate)}`} •{" "}
                    {tour.finalShowCount}/{tour.showCount} shows final •{" "}
                    {tour.playerCount} player
                    {tour.playerCount === 1 ? "" : "s"}
                  </div>
                  {tour.blocker && (
                    <div className="text-sm mt-1 text-amber-400">
                      {tour.blocker}
                      {tour.action === "complete" && (
                        <>
                          {" "}
                          <Link
                            href="/admin/complete-shows"
                            className="underline"
                          >
                            Finalize Shows
                          </Link>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {button && tour.action && (
                  <button
                    onClick={() => handleAction(tour, tour.action!)}
                    disabled={busy || tour.blocker !== null}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-blue-500/20 hover:bg-blue-500/30 text-blue-400 hover:text-blue-300 rounded-lg border-2 border-blue-500/30 hover:border-blue-500/50 transition-all disabled:opacity-50 disabled:cursor-not-allowed font-medium"
                  >
                    {busy ? (
                      <>
                        <LoadingDonut size="xs" color="currentColor" />
                        {button.busy}
                      </>
                    ) : (
                      <>
                        <button.icon className="h-4 w-4" />
                        {button.label}
                      </>
                    )}
                  </button>
                )}
              </CardContent>
            </Card>
          )
        })}
      </div>

      {closedTours.length > 0 && (
        <div>
          <h2 className="text-lg font-semibold text-white">Closed</h2>
          <ul className="mt-2 divide-y divide-[#4a6b7d]/40 rounded-lg border-2 border-[#4a6b7d]/40">
            {closedTours.map((tour) => (
              <li
                key={tour.id}
                className="flex items-center justify-between gap-4 px-4 py-2 text-sm"
              >
                <Link
                  href={`/leaderboard/${tour.id}`}
                  className="text-slate-300 hover:text-white"
                >
                  {tour.name}
                </Link>
                <span className="text-slate-500">
                  {formatDate(tour.startDate)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
