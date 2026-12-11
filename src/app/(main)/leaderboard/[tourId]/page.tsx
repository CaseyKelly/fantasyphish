import { prisma } from "@/lib/prisma"
import { auth } from "@/lib/auth"
import { Metadata } from "next"
import { notFound } from "next/navigation"
import LeaderboardClient from "../LeaderboardClient"
import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { withRetry } from "@/lib/db-retry"
import { isPodiumAwarded, loadLeaderboard } from "../leaderboard-data"

interface TourLeaderboardPageProps {
  params: Promise<{ tourId: string }>
}

export async function generateMetadata({
  params,
}: TourLeaderboardPageProps): Promise<Metadata> {
  const { tourId } = await params
  const tour = await withRetry(
    () =>
      prisma.tour.findUnique({
        where: { id: tourId },
      }),
    { operationName: "find tour for metadata" }
  )

  // The page serves only a tour whose podium is awarded; any other 404s
  if (!tour || !isPodiumAwarded(tour.status)) {
    return {
      title: "Tour Not Found",
    }
  }

  return {
    title: `${tour.name} Leaderboard`,
    description: `View the final leaderboard and results for ${tour.name}.`,
    openGraph: {
      title: `${tour.name} Leaderboard | FantasyPhish`,
      description: `View the final leaderboard and results for ${tour.name}.`,
    },
    alternates: {
      canonical: `/leaderboard/${tourId}`,
    },
  }
}

/**
 * A completed or closed tour's own leaderboard. An active tour is only on the
 * main leaderboard, so any other tour is not found here.
 */
export default async function TourLeaderboardPage({
  params,
}: TourLeaderboardPageProps) {
  const { tourId } = await params
  const [session, leaderboard] = await Promise.all([
    auth(),
    loadLeaderboard(tourId),
  ])

  if (!leaderboard?.tour.podiumAwarded) {
    notFound()
  }

  return (
    <div className="space-y-6">
      {/* Back Link */}
      <Link
        href="/leaderboard/history"
        className="inline-flex items-center gap-2 text-orange-400 hover:text-orange-300"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to History
      </Link>

      {/* Leaderboard */}
      <LeaderboardClient
        leaderboard={leaderboard}
        currentUserId={session?.user?.id || null}
        hasPastTours={false}
      />
    </div>
  )
}
