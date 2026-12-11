import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { redirect } from "next/navigation"
import { isAdmin } from "@/lib/admin"
import { Metadata } from "next"
import ResultsClient from "./ResultsClient"
import { withRetry } from "@/lib/db-retry"
import { playerStats } from "@/lib/player-stats"
import { clockShowStatus } from "@/lib/show-lock"
import { pickView } from "@/lib/pick-view"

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
          picks: { include: { song: true } },
        },
        orderBy: {
          show: { showDate: "desc" },
        },
      }),
    { operationName: "find user results" }
  )

  const stats = playerStats(submissions)

  return {
    submissions: submissions.map((submission) => ({
      id: submission.id,
      show: {
        id: submission.show.id,
        venue: submission.show.venue,
        city: submission.show.city,
        state: submission.show.state,
        country: submission.show.country,
        showDate: submission.show.showDate,
        // Clock-only lock: never calls phish.net
        status: clockShowStatus(submission.show),
      },
      pickView: pickView(submission, submission.show),
    })),
    stats: {
      totalSubmissions: submissions.length,
      showsPlayed: stats.showsPlayed,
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

  return (
    <ResultsClient
      submissions={submissions}
      stats={stats}
      isAdmin={isAdmin(session)}
    />
  )
}
