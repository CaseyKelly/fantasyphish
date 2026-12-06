import { auth } from "@/lib/auth"
import { isAdmin } from "@/lib/admin"
import { redirect, notFound } from "next/navigation"
import { Metadata } from "next"
import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import {
  getPodium,
  getTourSummaries,
  getUpcomingTourWarnings,
  nextTourAction,
  tourActionBlocker,
} from "@/lib/tour-status"
import { UpcomingTourWarnings } from "../UpcomingTourWarnings"
import ToursClient, { type TourRow } from "./ToursClient"

export const metadata: Metadata = {
  title: "Tours",
  robots: {
    index: false,
    follow: false,
  },
}

export default async function AdminToursPage() {
  const session = await auth()
  if (!session?.user?.id) {
    redirect("/login")
  }

  if (!isAdmin(session)) {
    notFound()
  }

  const now = new Date()
  const [tours, warnings] = await Promise.all([
    getTourSummaries(),
    getUpcomingTourWarnings(now),
  ])

  const activeTour = tours.find((tour) => tour.status === "ACTIVE") ?? null
  const completedTour =
    tours.find((tour) => tour.status === "COMPLETED") ?? null

  const rows: TourRow[] = await Promise.all(
    tours.map(async (tour) => {
      const action = nextTourAction(tour)
      const otherActive =
        activeTour && activeTour.id !== tour.id ? activeTour.name : null
      const blocker = action
        ? tourActionBlocker(tour, action, otherActive)
        : null
      // Only a tour ready to complete needs its podium, for the confirm dialog
      const podium =
        action === "complete" && !blocker
          ? (await getPodium(tour.id)).map(
              ({ username, rank, totalPoints }) => ({
                username,
                rank,
                totalPoints,
              })
            )
          : []
      return {
        id: tour.id,
        name: tour.name,
        status: tour.status,
        startDate: tour.startDate.toISOString(),
        endDate: tour.endDate?.toISOString() ?? null,
        showCount: tour.showCount,
        finalShowCount: tour.finalShowCount,
        playerCount: tour.playerCount,
        action,
        blocker,
        podium,
      }
    })
  )

  return (
    <div className="space-y-8">
      <div>
        <Link
          href="/admin"
          className="inline-flex items-center gap-1 text-sm text-gray-400 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Admin
        </Link>
        <h1 className="mt-2 text-3xl font-bold font-display text-white">
          Tours
        </h1>
        <p className="mt-1 text-gray-400">
          Move a tour forward: activate it to put it on the leaderboard,
          complete it once every show is final to award the podium, then close
          it to move it to History. Tours never move back.
        </p>
      </div>

      <UpcomingTourWarnings warnings={warnings} now={now} />

      <ToursClient
        tours={rows}
        activeTourName={activeTour?.name ?? null}
        completedTourName={completedTour?.name ?? null}
      />
    </div>
  )
}
