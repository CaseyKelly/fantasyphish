import { prisma } from "@/lib/prisma"
import { Metadata } from "next"
import Link from "next/link"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { Trophy, Calendar, ArrowRight } from "lucide-react"
import { parseUTCDate } from "@/lib/date-utils"
import { withRetry } from "@/lib/db-retry"
import {
  getTourStandings,
  isOnPodium,
  type TourStanding,
} from "@/lib/leaderboard"

export const metadata: Metadata = {
  title: "Leaderboard History",
  description:
    "View past FantasyPhish tour results and winners from previous tours.",
  openGraph: {
    title: "Leaderboard History | FantasyPhish",
    description:
      "View past FantasyPhish tour results and winners from previous tours.",
  },
  alternates: {
    canonical: "/leaderboard/history",
  },
}

interface PastTour {
  id: string
  name: string
  startDate: Date
  endDate: Date | null
  showCount: number
  participantCount: number
  podium: TourStanding[]
}

async function getPastTours(): Promise<PastTour[]> {
  const closedTours = await withRetry(
    () =>
      prisma.tour.findMany({
        where: {
          status: "CLOSED",
        },
        orderBy: { endDate: "desc" },
        include: {
          shows: {
            select: {
              id: true,
            },
          },
        },
      }),
    { operationName: "find closed tours" }
  )

  // Standings are recomputed from submissions on every request rather than
  // stored when a tour closes, so a later scoring fix changes a past podium.
  const pastTours: PastTour[] = []
  for (const tour of closedTours) {
    const standings = await getTourStandings(tour.id)
    pastTours.push({
      id: tour.id,
      name: tour.name,
      startDate: tour.startDate,
      endDate: tour.endDate,
      showCount: tour.shows.length,
      participantCount: standings.length,
      podium: standings.filter(isOnPodium),
    })
  }

  return pastTours
}

export default async function LeaderboardHistoryPage() {
  const pastTours = await getPastTours()

  // Only show tours with participants (filter out synced tours with no data)
  const toursWithData = pastTours.filter((tour) => tour.participantCount > 0)

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold font-display text-white">
            Leaderboard History
          </h1>
          <p className="text-slate-400 mt-2">
            Past tour results and championship winners
          </p>
        </div>
        <Link
          href="/leaderboard"
          className="text-orange-400 hover:text-orange-300 flex items-center gap-2"
        >
          Current Leaderboard
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>

      {/* Past Tours */}
      {toursWithData.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <Trophy className="h-12 w-12 text-slate-500 mx-auto mb-4" />
            <p className="text-slate-400">No past tours yet.</p>
            <p className="text-sm text-slate-500 mt-2">
              Completed tours will appear here.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          {toursWithData.map((tour) => (
            <Card
              key={tour.id}
              className="bg-slate-800/50 border-slate-700 hover:border-orange-500/50 transition-colors"
            >
              <CardHeader className="border-b border-slate-700">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-3">
                    <div className="p-2 bg-orange-500/20 rounded-lg">
                      <Calendar className="h-5 w-5 text-orange-500" />
                    </div>
                    <div>
                      <h2 className="text-xl font-semibold text-white">
                        {tour.name}
                      </h2>
                      <p className="text-sm text-slate-400">
                        {parseUTCDate(tour.startDate, "MMM d, yyyy")}
                        {tour.endDate && (
                          <> - {parseUTCDate(tour.endDate, "MMM d, yyyy")}</>
                        )}
                      </p>
                    </div>
                  </div>
                  <Link
                    href={`/leaderboard/${tour.id}`}
                    className="text-orange-400 hover:text-orange-300 flex items-center gap-2 text-sm"
                  >
                    View Full Results
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              </CardHeader>
              <CardContent className="pt-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Tour Stats */}
                  <div className="space-y-2">
                    <p className="text-sm text-slate-400">
                      {tour.showCount} show{tour.showCount !== 1 ? "s" : ""} •{" "}
                      {tour.participantCount} participant
                      {tour.participantCount !== 1 ? "s" : ""}
                    </p>
                  </div>

                  {/* Podium */}
                  <div className="space-y-2">
                    <p className="text-sm font-medium text-slate-300 mb-3">
                      🏆 Podium
                    </p>
                    {tour.podium.length === 0 ? (
                      <p className="text-sm text-slate-500">No participants</p>
                    ) : (
                      <div className="space-y-2">
                        {tour.podium.map((standing) => {
                          const medal =
                            standing.rank === 1
                              ? "🥇"
                              : standing.rank === 2
                                ? "🥈"
                                : "🥉"
                          return (
                            <div
                              key={standing.userId}
                              className="flex items-center justify-between text-sm"
                            >
                              <span className="text-slate-300">
                                {medal} #{standing.rank} {standing.username}
                              </span>
                              <span className="font-semibold text-orange-400">
                                {standing.totalPoints}{" "}
                                {standing.totalPoints === 1 ? "pt" : "pts"}
                              </span>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
