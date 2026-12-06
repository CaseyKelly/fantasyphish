import { auth } from "@/lib/auth"
import { showStatus } from "@/lib/show-state"
import { Metadata } from "next"
import LeaderboardClient from "./LeaderboardClient"
import {
  currentShow,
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

  // The show the Show view is about: the tour's latest show past its lock time
  const lastLockedShow = await getCurrentOrLastShow(currentTourId)
  const currentShowSetlist = setlistView(lastLockedShow?.setlistJson ?? null)
  const showLeaderboard = lastLockedShow
    ? await getLeaderboard(
        showSubmissionWhere(lastLockedShow.id),
        "find show leaderboard users"
      )
    : []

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
      tourLeaderboard={tourLeaderboard}
      showLeaderboard={showLeaderboard}
      currentShow={
        lastLockedShow
          ? {
              showDate: lastLockedShow.showDate,
              venue: lastLockedShow.venue,
              city: lastLockedShow.city,
              state: lastLockedShow.state,
              // Lock time has passed, so it's locked, live or final
              status: showStatus({
                isComplete: lastLockedShow.isComplete,
                isLocked: true,
                setlistJson: lastLockedShow.setlistJson,
              }),
            }
          : null
      }
      currentShowSetlist={currentShowSetlist}
      tourCard={tourCard}
      currentUserId={session?.user?.id || null}
      hasPastTours={showPastTours}
    />
  )
}
