import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { redirect } from "next/navigation"
import { isAdminFeaturesEnabled } from "@/lib/env"
import { Metadata } from "next"
import ResultsClient from "./ResultsClient"
import { withRetry } from "@/lib/db-retry"
import { playerStats } from "@/lib/player-stats"

export const metadata: Metadata = {
  title: "Results",
  description:
    "View your FantasyPhish game results, scores, and performance across all shows you've played.",
  openGraph: {
    title: "Results | FantasyPhish",
    description:
      "View your FantasyPhish game results, scores, and performance across all shows you've played.",
  },
  alternates: {
    canonical: "/results",
  },
}

async function getResults(userId: string) {
  const submissions = await withRetry(
    () =>
      prisma.submission.findMany({
        where: { userId },
        include: {
          show: {
            include: { tour: true },
          },
          picks: {
            include: { song: true },
            orderBy: [{ pickType: "asc" }, { openerSet: "asc" }],
          },
        },
        orderBy: {
          show: { showDate: "desc" },
        },
      }),
    { operationName: "find user results" }
  )

  const stats = playerStats(submissions)

  return {
    submissions,
    stats: {
      totalSubmissions: submissions.length,
      scoredSubmissions: stats.showsPlayed,
      totalPoints: stats.totalPoints,
      avgPoints: stats.avgPoints,
      correctPicks: stats.correctPicks,
      totalPicks: stats.totalPicks,
      accuracy: stats.accuracy,
    },
  }
}

export default async function ResultsPage() {
  const session = await auth()
  if (!session?.user?.id) {
    redirect("/login")
  }

  const { submissions, stats } = await getResults(session.user.id)

  const showAdminControls =
    (session.user.isAdmin || false) && isAdminFeaturesEnabled()

  return (
    <ResultsClient
      submissions={submissions}
      stats={stats}
      isAdmin={showAdminControls}
    />
  )
}
