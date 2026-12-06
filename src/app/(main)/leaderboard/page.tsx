import { auth } from "@/lib/auth"
import { Metadata } from "next"
import LeaderboardClient from "./LeaderboardClient"
import {
  currentShow as currentScheduledShow,
  currentTour,
  hasPastTours,
  nextOpenShow,
} from "@/lib/schedule"
import {
  getLeaderboard,
  getCurrentOrLastShow,
  tourSubmissionWhere,
  showSubmissionWhere,
} from "@/lib/leaderboard"
import { setlistView } from "@/lib/setlist-matching"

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
  const tourLeaderboard = await getLeaderboard(
    tourSubmissionWhere(currentTourId),
    "find tour leaderboard users"
  )

  const currentShow = await getCurrentOrLastShow(currentTourId)
  const currentShowSetlist = setlistView(currentShow?.setlistJson ?? null)
  const showLeaderboard = currentShow
    ? await getLeaderboard(
        showSubmissionWhere(currentShow.id),
        "find show leaderboard users"
      )
    : []

  // The tour card: the current tour, with its current show as "Next" (none
  // once the tour is finished); else the next open show and its tour
  const tourShow = tour
    ? await currentScheduledShow(now, { tourId: tour.id })
    : null
  const showForDisplay = tour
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
      tourLeaderboard={tourLeaderboard}
      showLeaderboard={showLeaderboard}
      currentShow={
        currentShow
          ? {
              showDate: currentShow.showDate,
              venue: currentShow.venue,
              city: currentShow.city,
              state: currentShow.state,
              isComplete: currentShow.isComplete,
            }
          : null
      }
      currentShowSetlist={currentShowSetlist}
      nextShow={showForDisplay}
      currentUserId={session?.user?.id || null}
      hasPastTours={showPastTours}
    />
  )
}
