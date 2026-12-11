import { auth } from "@/lib/auth"
import { Metadata } from "next"
import LeaderboardClient from "./LeaderboardClient"
import { currentTour, hasPastTours } from "@/lib/schedule"
import { loadLeaderboard } from "./leaderboard-data"

export const metadata: Metadata = {
  title: "Leaderboard",
  description:
    "View the FantasyPhish tour leaderboard and see how you rank against other Phish fans in predicting setlists.",
  openGraph: {
    title: "Leaderboard | FantasyPhish",
    description:
      "View the FantasyPhish tour leaderboard and see how you rank against other Phish fans in predicting setlists.",
  },
  alternates: {
    canonical: "/leaderboard",
  },
}

/** The current tour's leaderboard; empty when there is no current tour. */
export default async function LeaderboardPage() {
  const now = new Date()
  const [session, tour, showPastTours] = await Promise.all([
    auth(),
    currentTour(now),
    hasPastTours(now),
  ])
  const leaderboard = tour ? await loadLeaderboard(tour.id, now) : null

  return (
    <LeaderboardClient
      leaderboard={leaderboard}
      currentUserId={session?.user?.id || null}
      hasPastTours={showPastTours}
    />
  )
}
