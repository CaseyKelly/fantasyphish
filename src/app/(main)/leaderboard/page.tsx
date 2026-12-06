import { auth } from "@/lib/auth"
import { Metadata } from "next"
import LeaderboardClient from "./LeaderboardClient"
import {
  currentShow,
  currentTour,
  hasPastTours,
  nextOpenShow,
} from "@/lib/schedule"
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

interface LeaderboardPageProps {
  searchParams: Promise<{ tourId?: string }>
}

export default async function LeaderboardPage({
  searchParams,
}: LeaderboardPageProps) {
  const session = await auth()
  const params = await searchParams
  const tourId = params.tourId

  const now = new Date()
  const [nextShow, tour, showPastTours] = await Promise.all([
    nextOpenShow(now),
    currentTour(now),
    hasPastTours(now),
  ])
  // Prioritize: manual tourId > current tour > next open show's tour
  const currentTourId = tourId || tour?.id || nextShow?.tourId || undefined
  const leaderboard = await loadLeaderboard(currentTourId, now)

  // The tour card: the current tour, with its current show as "Next" (none
  // once the tour is finished); else the next open show and its tour
  const tourShow = tour ? await currentShow(now, { tourId: tour.id }) : null
  const tourCard = tour
    ? {
        venue: tourShow?.venue ?? "",
        city: tourShow?.city ?? null,
        state: tourShow?.state ?? null,
        showDate: tourShow?.showDate ?? tour.startDate,
        tour,
      }
    : nextShow

  return (
    <LeaderboardClient
      tourLeaderboard={leaderboard.tourStandings}
      showLeaderboard={leaderboard.showStandings}
      currentShow={leaderboard.show}
      currentShowSetlist={leaderboard.setlist}
      tourCard={tourCard}
      currentUserId={session?.user?.id || null}
      hasPastTours={showPastTours}
    />
  )
}
